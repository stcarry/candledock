import { describe, expect, it } from 'vitest';
import { pineEma, macdTrades, fiveMa, visibleExtrema, AlertCursor, closedBars } from './strategies.js';
import type { Bar } from '../types.js';
const bars = (prices: number[]): Bar[] => prices.map((close, i) => ({time: i * 60_000, open: close + .25, high: close + 1, low: close - 1, close}));
describe('Pine MACD strategy', () => {
  it('seeds EMA with first close, without an SMA warmup', () => expect([...pineEma([10, 20, 30], 3)]).toEqual([10,15,22.5]));
  it('fills on next open, reversing by two units', () => {
    const b = bars([10,11,12,10,9,12,13]);
    const t = macdTrades(b, 2, 3, 2);
    expect(t.map(x => [x.bar,x.name,x.quantity,x.price])).toEqual([[2,'MacdLE',1,12.25],[4,'MacdSE',-2,9.25],[6,'MacdLE',2,13.25]]);
  });
  it('never fills an order without the next candle', () => expect(macdTrades(bars([10,11]),2,3,2)).toEqual([]));
});
describe('custom five averages', () => {
  it('uses full SMA warmup and candle wicks for inclusive Ready', () => {
    const b=bars([100,100,100]); b[2]={...b[2]!,low:101,high:105,close:104};
    const r=fiveMa(b,{p1:1,p2:2,p3:2,p4:3,p5:4,watch3:true,watch4:false,watch5:true,margin:.5});
    expect(Number.isNaN(r.averages[4]![2])).toBe(true);
    expect(r.ready[0]![2]).toBe(1); expect(r.ready[1]![2]).toBe(0);
  });
  it('Touch is proximity on every bar rather than a cross', () => {
    const r=fiveMa(bars([100,100,100,100]),{p1:1,p2:2,p3:2,p4:2,p5:2,margin:0,watch3:false});
    expect([...r.touch]).toEqual([0,1,1,1]); expect([...r.ready[0]!]).toEqual([0,0,0,0]);
  });
  it('finds extrema inside both visible boundaries, latest tie, beyond 500 bars', () => {
    const b=bars(Array(900).fill(10));b[20]!.high=50;b[30]!.high=50;b[500]!.high=100;b[11]!.low=1;
    expect(visibleExtrema(b,10,40)).toEqual({high:30,low:11});
  });
});
describe('confirmed fresh alert cursor', () => {
  it('baselines without replay, emits each new closed candle only once, even after backwards snapshots', () => {
    const c=new AlertCursor();expect(c.consume('A', [1,2])).toEqual([]);expect(c.consume('A',[1,2,3,4])).toEqual([3,4]);
    expect(c.consume('A',[1])).toEqual([]);expect(c.consume('A',[1,2,3,4])).toEqual([]);
    expect(c.consume('B',[1,2,3])).toEqual([]);
  });
  it('excludes intraday forming candles using request-start cutoff', () => expect(closedBars(bars([1,2,3]),'1',90_000).map(b=>b.time)).toEqual([0]));
  it('confirms the shortened last hourly candle at session close', () => {
    const b=bars([1]);b[0]!.time=90*60_000;
    expect(closedBars(b,'60',120*60_000,{start:0,end:120*60_000})).toHaveLength(1);
  });
  it('daily close follows session end, including early close, rather than midnight', () => {
    const b=bars([1,2]); const s={start:60_000,end:120_000};
    expect(closedBars(b,'1D',119_999,s).map(b=>b.time)).toEqual([0]);
    expect(closedBars(b,'1D',120_000,s).map(b=>b.time)).toEqual([0,60_000]);
  });
});
