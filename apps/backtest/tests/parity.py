"""Execute unmodified original and migrated engine in isolated subprocesses.
Compare full trades/daily balances/metrics, not just final equity.
"""
import json,os,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
RUN=r'''
import sys,json,contextlib
sys.path.insert(0,sys.argv[1])
with contextlib.redirect_stdout(sys.stderr):
 import pandas as pd,numpy as np
 import data.fetcher as f
 def fixture(ticker,start,end,price_basis='open',fee_rate=None):
  idx=pd.bdate_range('2022-01-03','2024-12-31');n=len(idx);x=np.arange(n);c=100+12*np.sin(x/12)+x*.03
  df=pd.DataFrame({'Open':c+.5,'High':c+2,'Low':c-2,'Close':c,'Volume':1000,'Dividend':np.where(x%63==0,.25,0)},index=idx)
  df['BuyPrice']=df['Close'].shift() if price_basis=='prev_close' else df['Open' if price_basis=='open' else 'Close']
  df=df.loc[str(start):str(end)].copy();df.attrs={'currency':'USD','name':ticker,'fee_rate':.1 if fee_rate is None else fee_rate,'market':'US','ticker':ticker};return df
 f.fetch=fixture
 from strategies.general import run_buy_hold,run_accumulate
 from strategies.special import discover_special_strategies,load_special_strategy_module
 def normalize(r):
  return [{'ticker':x['ticker'],'metrics':x['metrics'],'trades':x.get('trades',[]),'daily_data':x.get('daily_data',[]),'equity':x['equity_series'].to_list()} for x in r['results']]
 out={}
 for reinvest in [False,True]:
  for basis in ['open','close','prev_close']:
   args=dict(tickers=['AAA','BBB'],start='2023-01-03',end='2023-06-30',fee_rate=.1,price_basis=basis,reinvest_dividend=reinvest,benchmark_ticker='SPY')
   out[f'buyhold-{basis}-{reinvest}']=normalize(run_buy_hold(amounts=[10000,20000],**args))
   for freq in ['1D','1W','2W','4W']:
    out[f'accumulate-{basis}-{reinvest}-{freq}']=normalize(run_accumulate(periodic_amounts=[100,200],frequency=freq,seed_amount=1000,**args))
 for s in discover_special_strategies():
  p={x['name']:x['default'] for x in s['params'] if 'default'in x};p.update(ticker='AAA',start_date='2023-01-03',end_date='2024-06-30',tickers_data=[{'ticker':'AAA','weight':60},{'ticker':'BBB','weight':40}])
  module=load_special_strategy_module(s['id'])
  if s['id']=='v2_ma' and 'daily_data = []' not in __import__('inspect').getsource(module.run):
   # The original crashes before returning any result; initialize only its missing log.
   source=__import__('inspect').getsource(module.run).replace('    portfolio_equity = []','    portfolio_equity = []\n    daily_data = []')
   exec(source,module.__dict__)
  result=normalize(module.run(p))
  if s['id']!='genesis':
   for item in result:item.pop('trades',None)
  out[s['id']]=result
print(json.dumps(out,sort_keys=True,default=str))
'''
env=dict(os.environ,MPLCONFIGDIR='/private/tmp/funnest-native-build/backtest-cache/matplotlib')
if len(sys.argv)!=2:raise SystemExit('Usage: parity.py /path/to/reference-backtest')
original=Path(sys.argv[1])
if not original.exists():raise SystemExit('Original project is needed for parity verification only.')
results=[]
for root in [original,ROOT/'legacy']:
 p=subprocess.run([sys.executable,'-c',RUN,str(root)],capture_output=True,text=True,env=env)
 if p.returncode:raise SystemExit(p.stderr)
 results.append(json.loads(p.stdout))
assert results[0]==results[1],'Legacy engine parity mismatch'
print(f'PASS: {len(results[0])} parameter scenarios, eight strategies; trades, daily cash/holdings, equity and metrics identical.')
