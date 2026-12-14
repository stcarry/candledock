import {expect,it} from 'vitest';
import {closedBars} from '@funnest/charts';
import {aggregateThreeMinuteBars} from './three-minute';
const bar=(minute:number,open:number,close:number,volume:number)=>({time:minute*60_000,open,close,high:Math.max(open,close)+1,low:Math.min(open,close)-1,volume});
it('combines minute OHLCV and ignores quote ticks and duplicate snapshots',()=>{
  const bars=aggregateThreeMinuteBars([
    bar(0,10,12,5),bar(1,12,11,6),bar(1,12,14,8),bar(2,14,13,3),bar(2.5,15,20,2),bar(3,13,14,7),bar(9,14,16,2),
  ]);
  expect(bars).toEqual([{time:0,open:10,high:15,low:9,close:13,volume:16},bar(3,13,14,7),bar(9,14,16,2)]);
  expect(closedBars(bars,'3',180_000)).toEqual(bars.slice(0,1));
});
