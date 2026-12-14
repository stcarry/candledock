import {expect,it} from 'vitest';
import {aggregateCalendarBars} from './calendar-bars.js';
import {closedBars} from './strategies.js';

const bar = (iso:string, open:number, close:number) => ({
  time:Date.parse(iso), open, close, high:Math.max(open,close)+1, low:Math.min(open,close)-1, volume:5,
});
it('combines trading days into Monday weeks and preserves OHLCV',()=>{
  const friday=bar('2024-03-29T13:30:00Z',10,12);
  const monday=bar('2024-04-01T13:30:00Z',13,15);
  const tuesday=bar('2024-04-02T13:30:00Z',15,14);
  expect(aggregateCalendarBars([friday,monday,tuesday],'1W','America/New_York')).toEqual([
    friday,{...monday,high:16,close:14,volume:10},
  ]);
  expect(monday.close).toBe(15);
});
it('confirms a monthly candle at the exchange month boundary, including February',()=>{
  const bars=aggregateCalendarBars([
    bar('2024-02-01T00:00:00+09:00',10,12),bar('2024-02-29T00:00:00+09:00',12,14),
  ],'1M','Asia/Seoul');
  expect(bars).toHaveLength(1);
  expect(closedBars(bars,'1M',Date.parse('2024-02-29T14:59:59Z'),undefined,'Asia/Seoul')).toEqual([]);
  expect(closedBars(bars,'1M',Date.parse('2024-02-29T15:00:00Z'),undefined,'Asia/Seoul')).toEqual(bars);
});
it('uses the Monday boundary even if the stock week opens on Tuesday',()=>{
  const bars=[bar('2024-01-16T14:30:00Z',10,12)];
  expect(closedBars(bars,'1W',Date.parse('2024-01-22T04:59:59Z'),undefined,'America/New_York')).toEqual([]);
  expect(closedBars(bars,'1W',Date.parse('2024-01-22T05:00:00Z'),undefined,'America/New_York')).toEqual(bars);
});
