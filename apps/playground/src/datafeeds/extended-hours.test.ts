import {expect,it} from 'vitest';
import {closedBars} from '@funnest/charts';
import {annotateYahooSessions} from './extended-hours';

const seconds = (time: string) => Date.parse(`2026-11-27T${time}:00-05:00`) / 1000;
const bar = (time: string) => ({time:seconds(time)*1000,open:10,high:13,low:9,close:12});

it('classifies provider sessions, caps short candles, and removes trailing quote ticks', () => {
  const periods = {
    pre: [[{start:seconds('04:00'),end:seconds('09:30')}]],
    regular: [[{start:seconds('09:30'),end:seconds('13:00')}]],
    post: [[{start:seconds('13:00'),end:seconds('17:00')}]],
  };
  const bars = annotateYahooSessions([
    bar('09:00'),bar('09:30'),bar('12:30'),bar('13:00'),bar('16:00'),bar('16:59'),
  ], '60', periods);
  expect(bars.map(b=>b.marketSession)).toEqual(['pre','regular','regular','post','post']);
  expect(bars[0]?.endTime).toBe(seconds('09:30')*1000);
  expect(bars[2]?.endTime).toBe(seconds('13:00')*1000);
  expect(closedBars(bars,'60',seconds('13:00')*1000)).toEqual(bars.slice(0,3));
});

it('keeps the latest snapshot of duplicate minute envelopes', () => {
  const periods = {pre:{start:seconds('04:00'),end:seconds('09:30')}};
  const bars = annotateYahooSessions([bar('04:00'),{...bar('04:00'),close:11}], '1', undefined, periods);
  expect(bars).toHaveLength(1);
  expect(bars[0]).toMatchObject({marketSession:'pre',close:11});
});
