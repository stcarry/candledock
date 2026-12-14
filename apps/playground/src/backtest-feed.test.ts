import {describe,it,expect,vi} from 'vitest';
import {MarketDatafeed} from './market-datafeed';
import {setLangForTest} from './i18n';
setLangForTest('ko');
describe('legacy engine chart data',()=>{
 it('uses the exact engine input OHLC and never calls a live venue',async()=>{
  const feed=new MarketDatafeed(),live=vi.spyOn(feed.stock,'resolveSymbol');
  const symbol=feed.registerBacktest({ticker:'AAPL',name:'Apple',chart_data:[{date:'2024-01-02',open:80,high:83,low:79,close:82,volume:40}]});
  const info=await feed.resolveSymbol(symbol);
  expect(info.supportedResolutions).toEqual(['1D']);
  expect(info.exchange).toContain('백테스트');
  const result=await feed.getBars(info,'1D',{from:0,to:Infinity});
  expect(result.bars[0]).toMatchObject({open:80,close:82,high:83,low:79});
  expect(live).not.toHaveBeenCalled();
  expect(()=>feed.subscribeBars(info,'1D',()=>{} )()).not.toThrow();
  await expect(feed.getBars(info,'60',{from:0,to:Infinity})).rejects.toThrow('일봉');
 });
 it('rejects invalid bars and gives each run a distinct identity',()=>{
  const feed=new MarketDatafeed();
  expect(()=>feed.registerBacktest({ticker:'A',chart_data:[{date:'bad',open:1,high:2,low:0,close:1}]})).toThrow();
  const x={ticker:'A',chart_data:[{date:'2024-01-01',open:1,high:2,low:.5,close:1}]};
  expect(feed.registerBacktest(x)).not.toBe(feed.registerBacktest(x));
 });
});
