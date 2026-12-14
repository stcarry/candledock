import { describe, expect, it } from 'vitest';
import { createPaperAccount, executePaperOrder, executePaperTarget, evaluateStrategy, runBacktest } from './paper-engine.js';
import type { BacktestOptions, StrategySpec } from './paper-engine.js';
import type { Bar } from '../types.js';

const frictionless = { feeBps: 0, slippageBps: 0, allowShort: true };
const candles = (prices: number[]): Bar[] => prices.map((price, i) => ({
  time: i * 60_000, open: price, high: price, low: price, close: price,
}));
const macd: StrategySpec = { kind: 'macd', fast: 2, slow: 3, signal: 2 };
const options = (extra: Partial<BacktestOptions> = {}): BacktestOptions => ({
  strategy: macd, initialCapital: 1000, allocationPct: 100, feeBps: 0,
  slippageBps: 0, allowShort: true, from: 0, to: 1_000_000, ...extra,
});

describe('paper execution and accounting', () => {
  it('executes fractional orders immutably and separates cash from position value', () => {
    const initial = createPaperAccount(1000);
    const result = executePaperOrder(initial, 'buy', 2.5, 100, 1, frictionless);
    expect(result.error).toBeUndefined();
    expect(result.account.cash).toBe(750);
    expect(result.account.position).toEqual({ quantity: 2.5, averagePrice: 100 });
    expect(result.fill).toMatchObject({ time: 1, side: 'buy', quantity: 2.5, price: 100, fee: 0, equityAfter: 1000 });
    expect(initial.cash).toBe(1000);
    expect(initial.position.quantity).toBe(0);
  });

  it('charges adverse slippage and fees on both legs of a closed trade', () => {
    const costs = { ...frictionless, feeBps: 100, slippageBps: 100 };
    const bought = executePaperOrder(createPaperAccount(1000), 'buy', 2, 100, 1, costs);
    const sold = executePaperOrder(bought.account, 'sell', 2, 110, 2, costs);
    expect(bought.fill?.price).toBe(101);
    expect(sold.fill?.price).toBe(108.9);
    expect(sold.account.cash).toBeCloseTo(1011.602, 8);
    expect(sold.account.realizedPnl).toBeCloseTo(11.602, 8);
    expect(sold.account.feesPaid).toBeCloseTo(4.198, 8);
    expect(sold.account.closedTrades).toBe(1);
    expect(sold.account.winningTrades).toBe(1);
    expect(sold.account.position).toEqual({ quantity: 0, averagePrice: 0 });
  });

  it('rejects cash overspending and short exposure beyond one times equity', () => {
    const initial = createPaperAccount(1000);
    expect(executePaperOrder(initial, 'buy', 10.01, 100, 1, frictionless).error).toBeTruthy();
    expect(executePaperOrder(initial, 'sell', 10.01, 100, 1, frictionless).error).toBeTruthy();
    expect(executePaperOrder(initial, 'sell', 1, 100, 1, { ...frictionless, allowShort: false }).error).toBeTruthy();
    const short = executePaperOrder(initial, 'sell', 10, 100, 1, frictionless);
    expect(short.account.cash).toBe(2000);
    expect(short.account.position.quantity).toBe(-10);
    expect(executePaperOrder(short.account, 'sell', 1, 100, 2, frictionless).error).toBeTruthy();
    const cover = executePaperOrder(short.account, 'buy', 10, 90, 3, frictionless);
    expect(cover.account.cash).toBe(1100);
    expect(cover.account.realizedPnl).toBe(100);
  });

  it('aggregates partial exits into a single closed trade with net fees', () => {
    const costs = { ...frictionless, feeBps: 100 };
    const entry = executePaperOrder(createPaperAccount(1000), 'buy', 4, 100, 1, costs);
    const partial = executePaperOrder(entry.account, 'sell', 2, 101, 2, costs);
    expect(partial.account.closedTrades).toBe(0);
    const closed = executePaperOrder(partial.account, 'sell', 2, 101, 3, costs);
    expect(closed.account.closedTrades).toBe(1);
    expect(closed.account.winningTrades).toBe(0);
    expect(closed.account.realizedPnl).toBeCloseTo(-4.04, 8);
  });

  it('shares prospective target execution with backtests, including fees on reversals', () => {
    const settings = { ...frictionless, feeBps:100, slippageBps:100, allocationPct:50 };
    const opened = executePaperTarget(createPaperAccount(1000),1,100,1,settings);
    expect(opened.errors).toBeUndefined();
    expect(opened.account.position.quantity).toBeCloseTo(500/102.01,8);
    expect(executePaperTarget(opened.account,1,120,2,settings).fills).toEqual([]);
    const reversed = executePaperTarget(opened.account,-1,120,3,settings);
    expect(reversed.fills.map(f=>f.side)).toEqual(['sell','sell']);
    expect(reversed.fills[0]?.positionAfter).toBe(0);
    expect(reversed.account.position.quantity).toBeLessThan(0);
    expect(Math.abs(reversed.account.position.quantity)*120).toBeLessThan(reversed.fills[1]!.equityAfter*.51);
    const closed = executePaperTarget(reversed.account,0,100,4,settings);
    expect(closed.fills.map(f=>f.side)).toEqual(['buy']);
    expect(closed.account.position.quantity).toBe(0);
    expect(closed.account.closedTrades).toBe(2);
    expect(executePaperTarget(opened.account,-1,120,3,{...settings,allowShort:false}).account.position.quantity).toBe(0);
    expect(executePaperTarget(opened.account,0,120,3,{...settings,allocationPct:101}).errors?.length).toBe(1);
  });

  it('preserves very small fractions without bypassing cash or short constraints', () => {
    const tiny = createPaperAccount(1e-12);
    const bought = executePaperOrder(tiny,'buy',5e-13,1,1,frictionless);
    expect(bought.account.position.quantity).toBe(5e-13);
    expect(bought.account.cash).toBe(5e-13);
    expect(executePaperOrder(tiny,'buy',1e-10,1,1,frictionless).error).toBeTruthy();
    expect(executePaperOrder(tiny,'sell',5e-13,1,1,{...frictionless,allowShort:false}).error).toBeTruthy();
    const targeted = executePaperTarget(tiny,1,1,1,{...frictionless,allocationPct:100});
    expect(targeted.account.position.quantity).toBe(1e-12);
  });

  it('rejects invalid orders and arithmetic overflow without mutating the account', () => {
    const account=createPaperAccount(1000);
    for(const quantity of [0,-1,NaN,Infinity,1e308]) {
      const result=executePaperOrder(account,'sell',quantity,100,1,frictionless);
      expect(result.error).toBeTruthy();
      expect(result.account).toBe(account);
    }
    expect(executePaperOrder(account,'buy',1,0,1,frictionless).error).toBeTruthy();
    expect(executePaperOrder(account,'buy',1,1,NaN,frictionless).error).toBeTruthy();
    expect(executePaperOrder(account,'buy',1,1,1,{...frictionless,feeBps:-1}).error).toBeTruthy();
    expect(()=>createPaperAccount(Infinity)).toThrow();
  });
});

describe('causal strategy targets', () => {
  it('persists MACD targets, including its final unfillable signal', () => {
    expect(evaluateStrategy(candles([10,11,12,10,9,12,13]), macd)).toEqual([0,1,1,-1,-1,1,1]);
  });

  it('waits for a full SMA and handles equality at crossings', () => {
    const strategy: StrategySpec = { kind: 'rules',
      entry: { left: {kind:'close'}, op:'crossAbove', right:{kind:'sma',period:2} },
      exit: { left: {kind:'close'}, op:'crossBelow', right:{kind:'sma',period:2} },
    };
    expect(evaluateStrategy(candles([2,2,4,4,1,1]), strategy)).toEqual([0,0,1,1,0,0]);
  });

  it('uses Wilder RSI with warmup and gives exits priority over simultaneous entries', () => {
    const strategy: StrategySpec = { kind: 'rules',
      entry: { left:{kind:'rsi',period:2}, op:'gt', right:{kind:'constant',value:60} },
      exit: { left:{kind:'rsi',period:2}, op:'lt', right:{kind:'constant',value:40} },
    };
    expect(evaluateStrategy(candles([10,11,12,11,10,11,12]), strategy)).toEqual([0,0,1,1,0,1,1]);
    const both: StrategySpec = { kind:'rules',
      entry:{left:{kind:'close'},op:'gt',right:{kind:'constant',value:0}},
      exit:{left:{kind:'close'},op:'gt',right:{kind:'constant',value:0}},
    };
    expect(evaluateStrategy(candles([1,2]),both)).toEqual([0,0]);
  });

  it('evaluates EMA rules without using any future candles', () => {
    const strategy: StrategySpec = { kind:'rules',
      entry:{left:{kind:'close'},op:'gt',right:{kind:'ema',period:3}},
      exit:{left:{kind:'close'},op:'lt',right:{kind:'ema',period:3}},
    };
    const bars = candles([10,12,11,9,13]);
    expect(evaluateStrategy(bars,strategy)).toEqual([0,1,1,0,1]);
    for (let n=1;n<=bars.length;n++) expect(evaluateStrategy(bars.slice(0,n),strategy)).toEqual([0,1,1,0,1].slice(0,n));
  });

  it('rejects invalid periods, nonfinite data, unsorted and duplicate times', () => {
    expect(() => evaluateStrategy(candles([1,2]),{...macd,fast:0})).toThrow();
    expect(() => evaluateStrategy(candles([1,2]),{...macd,signal:1.5})).toThrow();
    expect(() => evaluateStrategy(candles([1,NaN]),macd)).toThrow();
    expect(() => evaluateStrategy(candles([1,2]).reverse(),macd)).toThrow();
    expect(() => evaluateStrategy([candles([1])[0]!,candles([1])[0]!],macd)).toThrow();
  });
});

describe('next-open interval backtests', () => {
  it('fills at the next open, marks without forced liquidation, and ignores final unfillable target', () => {
    const bars = candles([100,110,120]);
    const r = runBacktest(bars,options({targets:[1,1,-1]}));
    expect(r.fills).toHaveLength(1);
    expect(r.fills[0]).toMatchObject({time:60_000,price:110,side:'buy'});
    expect(r.position.quantity).toBeCloseTo(1000/110,8);
    expect(r.cash).toBeCloseTo(0,8);
    expect(r.equity).toBeCloseTo(1090.9090909,7);
    expect(r.realizedPnl).toBe(0);
    expect(r.unrealizedPnl).toBeCloseTo(90.9090909,7);
    expect(r.closedTrades).toBe(0);
  });

  it('closes with correct cash, realized profit and closed-trade win rate', () => {
    const r=runBacktest(candles([100,100,120,120]),options({targets:[1,1,0,0]}));
    expect(r.fills.map(f=>[f.time,f.side,f.quantity])).toEqual([[60_000,'buy',10],[180_000,'sell',10]]);
    expect(r.equity).toBe(1200);
    expect(r.netPnl).toBe(200);
    expect(r.realizedPnl).toBe(200);
    expect(r.unrealizedPnl).toBe(0);
    expect(r.returnPct).toBe(20);
    expect(r.closedTrades).toBe(1);
    expect(r.winRate).toBe(100);
  });

  it('warms indicators before the inclusive interval without inheriting old positions', () => {
    const bars=candles([10,11,12,10,9,12,13]);
    const r=runBacktest(bars,options({from:120_000,to:240_000}));
    expect(r.fills).toHaveLength(1);
    expect(r.fills[0]).toMatchObject({time:240_000,side:'sell',price:9});
    expect(r.equityCurve.map(p=>p.time)).toEqual([120_000,180_000,240_000]);
    expect(runBacktest(bars,options({from:120_000,to:239_999})).fills).toHaveLength(0);
  });

  it('does not execute a pre-interval signal whose next open is inside the interval', () => {
    const r=runBacktest(candles([100,100,100,100]),options({targets:[1,1,1,1],from:60_000}));
    expect(r.fills).toHaveLength(0);
    expect(r.equity).toBe(1000);
  });

  it('closes before reversing and sizes each new leg from available post-cost equity', () => {
    const r=runBacktest(candles([100,100,100,100]),options({targets:[1,-1,-1,-1],feeBps:100,slippageBps:100}));
    expect(r.fills.map(f=>f.side)).toEqual(['buy','sell','sell']);
    expect(r.fills[1]?.positionAfter).toBe(0);
    expect(r.fills[2]?.positionAfter).toBeLessThan(0);
    expect(r.feesPaid).toBeCloseTo(r.fills.reduce((total,f)=>total+f.fee,0),8);
    expect(Math.abs(r.position.quantity)*100).toBeLessThanOrEqual(r.equity+1e-7);
    expect(r.netPnl).toBeCloseTo(r.realizedPnl+r.unrealizedPnl,8);
  });

  it('maps bearish targets to flat when short selling is disabled', () => {
    const r=runBacktest(candles([100,100,100,100]),options({targets:[1,-1,-1,-1],allowShort:false}));
    expect(r.fills.map(f=>f.side)).toEqual(['buy','sell']);
    expect(r.position.quantity).toBe(0);
    expect(r.closedTrades).toBe(1);
  });

  it('measures drawdown from initial capital and later equity peaks', () => {
    const r=runBacktest(candles([100,100,120,90,108]),options({targets:[1,1,1,1,1]}));
    expect(r.equityCurve.map(p=>p.equity)).toEqual([1000,1000,1200,900,1080]);
    expect(r.maxDrawdownPct).toBe(25);
  });

  it('validates supplied targets and finite capital, cost, interval and allocation options', () => {
    const bars=candles([100,100]);
    for (const invalid of [{initialCapital:0},{allocationPct:101},{allocationPct:-1},{feeBps:NaN},{slippageBps:10_000},{from:2,to:1},{from:NaN}]) {
      expect(()=>runBacktest(bars,options(invalid))).toThrow();
    }
    expect(()=>runBacktest(bars,options({targets:[1]}))).toThrow();
    expect(()=>runBacktest(bars,options({targets:[1,2] as unknown as [1,0]}))).toThrow();
    expect(runBacktest(bars,options({allocationPct:0,targets:[1,1]})).fills).toEqual([]);
  });

  it('keeps unallocated cash available and records a losing half-allocation round trip', () => {
    const r=runBacktest(candles([100,100,80,80]),options({allocationPct:50,targets:[1,1,0,0]}));
    expect(r.fills.map(f=>f.quantity)).toEqual([5,5]);
    expect(r.equity).toBe(900);
    expect(r.realizedPnl).toBe(-100);
    expect(r.winRate).toBe(0);
    expect(r.maxDrawdownPct).toBe(10);
  });

  it('marks a short profit without treating sale proceeds as buying power', () => {
    const r=runBacktest(candles([100,100,80]),options({targets:[-1,-1,-1]}));
    expect(r.cash).toBe(2000);
    expect(r.position.quantity).toBe(-10);
    expect(r.equity).toBe(1200);
    expect(r.unrealizedPnl).toBe(200);
    expect(r.realizedPnl).toBe(0);
  });

  it('returns a funded flat account for empty and entirely excluded ranges', () => {
    for (const bars of [[],candles([100,100])]) {
      const r=runBacktest(bars,options({from:200_000,to:300_000}));
      expect(r.fills).toEqual([]);
      expect(r.equityCurve).toEqual([]);
      expect(r.equity).toBe(1000);
      expect(r.netPnl).toBe(0);
      expect(r.maxDrawdownPct).toBe(0);
    }
  });

  it('shows opening fees as a drawdown even in an otherwise flat market', () => {
    const r=runBacktest(candles([100,100,100]),options({targets:[1,1,1],feeBps:100}));
    expect(r.equity).toBeCloseTo(990.09900990099,8);
    expect(r.realizedPnl).toBeCloseTo(-9.900990099,8);
    expect(r.unrealizedPnl).toBe(0);
    expect(r.maxDrawdownPct).toBeCloseTo(.9900990099,8);
  });
});
