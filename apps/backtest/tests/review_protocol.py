import asyncio,json,os,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
os.environ['FUNNEST_BACKTEST_DATA']=tempfile.mkdtemp()
os.environ['MPLCONFIGDIR']='/private/tmp/funnest-native-build/backtest-cache/matplotlib'
import worker
import pandas as pd

def fixture(ticker,start,end,price_basis='open',fee_rate=None):
 index=pd.bdate_range(start,end)
 if ticker=='BBB':index=index.delete(3)
 df=pd.DataFrame({'Open':100.,'High':103.,'Low':98.,'Close':101.,'Volume':1000,'Dividend':0.,'BuyPrice':100.},index=index)
 df.attrs={'currency':'USD','name':ticker,'fee_rate':.1,'ticker':ticker,'market':'US'};return df
worker.original_fetch=fixture
async def check():
 payload={'strategy_type':'accumulate','tickers':['AAA','BBB'],'amounts':[100,100],'seed_amount':1000,'frequency':'1D','start_date':'2024-01-02','end_date':'2024-02-02'}
 response=await worker.request({'path':'/api/backtest/general','method':'POST','body':json.dumps(payload)})
 body=response['body'];assert body.get('ok'),body
 reviews=body['review_results'];assert len(reviews)==2
 for r in reviews:
  days={b['date'] for b in r['chart_data']}
  assert len(days)==len(r['daily_data'])
  assert all(t['date'] in days for t in r['trades'])
 # Verify the BBB missing day is the aligned frame, not the pre-alignment fetch.
 assert len(reviews[1]['chart_data'])==len(reviews[0]['chart_data'])
 compare={'start_date':'2024-01-02','end_date':'2024-02-02','items':[{'strategy_type':'buyhold','tickers':['AAA'],'amounts':[1000]},{'strategy_type':'accumulate','tickers':['AAA'],'amounts':[100],'frequency':'1D'}]}
 body=(await worker.request({'path':'/api/backtest/compare','method':'POST','body':json.dumps(compare)}))['body']
 assert body.get('ok'),body
 assert len(body['review_results'])==2
 assert all(r['trades'] and r['chart_data'] for r in body['review_results'])
 assert len(body['review_results'][0]['trades'])!=len(body['review_results'][1]['trades'])
 print('PASS: aligned simulation prices and distinct comparison execution logs')
asyncio.run(check())
