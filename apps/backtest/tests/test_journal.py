import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'legacy'))
import pandas as pd,numpy as np
from strategies.special import load_special_strategy_module

def fixture(ticker,start,end,*args,**kwargs):
 idx=pd.bdate_range('2022-01-03','2024-06-30');x=np.arange(len(idx));c=100+14*np.sin(x/9)+x*.02
 df=pd.DataFrame({'Open':c+.5,'High':c+4,'Low':c-4,'Close':c,'BuyPrice':c+.5,'Volume':1000,'Dividend':0},index=idx).loc[start:end].copy()
 df.attrs={'currency':'USD','name':ticker,'fee_rate':.1};return df
class JournalTests(unittest.TestCase):
 def test_trade_logs_reconcile_with_original_daily_holdings(self):
  for name in ['raore_vr','raore_vr_fix_buy','raore_vr_v2','raore_infinite']:
   with self.subTest(strategy=name):
    m=load_special_strategy_module(name);m.fetch=fixture
    r=m.run({'ticker':'AAA','start_date':'2023-01-03','end_date':'2023-05-30'})['results'][0]
    self.assertTrue(r.get('trades'),'missing execution journal')
    for day in r['daily_data']:
     qty=sum(t['qty']*(1 if t['action']=='BUY' else -1) for t in r['trades'] if t['date']<=day['date'])
     self.assertAlmostEqual(qty,day['qty'],delta=.00006)
 def test_v2_runs_and_records_asset_trades(self):
  m=load_special_strategy_module('v2_ma');m.fetch=fixture
  result=m.run({'ticker':'AAA','start_date':'2023-01-03','end_date':'2024-06-30'})
  self.assertTrue(result['results'][0]['daily_data'])
  self.assertTrue(m.REVIEW_RESULTS[0]['trades'])

class GeneralJournalTests(unittest.TestCase):
 def test_dividend_reinvestment_is_logged_at_actual_day_and_price(self):
  import strategies.general as module
  df=fixture('AAA','2023-01-03','2023-02-03');df.loc[df.index[3],'Dividend']=2
  for run,args in [(module._simulate_buy_hold,(10000,.1,True,'USD')),(module._simulate_accumulate,(100,'1D',1000,.1,True,'USD'))]:
   r=run('AAA',df,*args)
   self.assertTrue(r.get('execution_trades'))
   for day in r['daily_data']:
    qty=sum(t['qty'] for t in r['execution_trades'] if t['date']<=day['date'])
    self.assertAlmostEqual(qty,day['shares'],delta=.00006)
