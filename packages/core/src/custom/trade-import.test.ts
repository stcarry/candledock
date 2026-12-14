import { describe, expect, it } from 'vitest';
import { matchTradeLots, parseTradeFile } from './trade-import.js';
import type { VisualFill } from './trade-import.js';

const fill = (id: string, side: 'buy' | 'sell', price: number, quantity: number, time = 1): VisualFill => ({
  id, side, price, quantity, time, fee: 0, estimated: false,
});

describe('trade file imports', () => {
  it('reads native execution CSV with BOM, quoted commas, escaped quotes and multiline reasons', () => {
    const [data] = parseTradeFile('\uFEFFtime,side,price,quantity,fee,reason\r\n2026-01-02T14:30:00.000Z,buy,101.25,0.5,0.03,"signal, \"\"first\"\"\nentry"\r\n2026-01-03T14:30:00Z,sell,105,0.5,0.04,exit\r\n', 'TQQQ.csv');
    expect(data?.basis).toBe('execution');
    expect(data?.fills).toHaveLength(2);
    expect(data?.fills[0]).toMatchObject({ time: 1767364200000, side: 'buy', price: 101.25, quantity: .5, fee: .03, estimated: false, label: 'signal, "first"\nentry' });
    expect(data?.fills[0]?.id).not.toBe(data?.fills[1]?.id);
  });

  it('reads app results and Genesis trades without converting execution prices to daily closes', () => {
    const data = parseTradeFile(JSON.stringify({ results: [
      { ticker: 'TQQQ', name: 'Nasdaq strategy', trades: [
        { date: '2026-01-02', action: '초기매수', shares: 2, price: 99, fee: 1 },
        { date: '2026-01-03', action: '매도', qty: 1, price: 104 },
      ], daily_data: [{ date: '2026-01-02', close: 110 }] },
      { ticker: 'HL:BTC', name: 'Genesis', trades: [{ date: '2026-01-02', action: 'BUY', qty: .01, price: 90000, tag: 'genesis', cash_after: 100, qty_after: .01, avg_after: 90000 }] },
    ] }), 'result.json');
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ symbol: 'TQQQ', name: 'Nasdaq strategy', basis: 'execution' });
    expect(data[0]?.fills.map(f => [f.side, f.price, f.quantity, f.estimated])).toEqual([['buy', 99, 2, false], ['sell', 104, 1, false]]);
    expect(data[0]?.fills[0]).toMatchObject({ time: 1767312000000, day: '2026-01-02', fee: 1 });
    expect(data[1]).toMatchObject({ symbol: 'HYPERLIQUID:BTC' });
    expect(data[1]?.fills[0]).toMatchObject({ label: 'genesis', price: 90000 });
  });

  it('splits mixed ticker rows into separate datasets while retaining source order', () => {
    const data = parseTradeFile('ticker,time,side,price,quantity\nHL:BTC,1767312000000,BUY,90000,0.1\nTQQQ,1767312000,SELL,100,2\nHL:BTC,1767312000000,BUY,90001,0.2');
    expect(data.map(d => d.symbol)).toEqual(['HYPERLIQUID:BTC', 'TQQQ']);
    expect(data[0]?.fills.map(f => f.price)).toEqual([90000, 90001]);
    expect(data[1]?.fills[0]?.time).toBe(1767312000000);
  });

  it('accepts Korean execution headers', () => {
    const [data] = parseTradeFile('날짜,매수매도,체결가,수량,수수료\n2026-01-02,적립매수,"1,200.50",2.5,0\n2026-01-03,매도,1300,1,1');
    expect(data?.basis).toBe('execution');
    expect(data?.fills.map(f => [f.side, f.price])).toEqual([['buy', 1200.5], ['sell', 1300]]);
  });

  it('labels backtest daily quantity exports as estimates at the close', () => {
    const [data] = parseTradeFile('날짜,종가,보유수량,평단가,당일매수(주),당일매도(주),매매동작,총자산\n2026-01-02,100,2,99,2,0,초기매수,1000\n2026-01-03,110,1,99,0,1,매도,1020\n2026-01-04,115,1,99,0,0,보유,1025', 'backtest_daily_TQQQ_20261124.csv');
    expect(data).toMatchObject({ symbol: 'TQQQ', basis: 'daily-reference' });
    expect(data?.fills.map(f => [f.side, f.price, f.quantity, f.estimated])).toEqual([['buy', 100, 2, true], ['sell', 110, 1, true]]);
    expect(data?.notes.join(' ')).toMatch(/close|종가/i);
    expect(data?.fills.every(f => Boolean(f.label))).toBe(true);
  });

  it.each([
    ['backtest_daily_HL_BTC_20261124.csv', 'HYPERLIQUID:BTC'],
    ['backtest_daily_005930_KS_20261124.csv', '005930.KS'],
    ['backtest_daily_035900_KQ_20261124.csv', '035900.KQ'],
  ])('restores known escaped symbols in legacy filename %s', (filename, symbol) => {
    const [data] = parseTradeFile('date,close,buy_qty,sell_qty\n2026-01-02,100,1,0', filename);
    expect(data?.symbol).toBe(symbol);
  });

  it('preserves ambiguous underscores in legacy filenames', () => {
    const [data] = parseTradeFile('date,close,buy_qty,sell_qty\n2026-01-02,100,1,0', 'backtest_daily_FUND_CLASS_A_20261124.csv');
    expect(data?.symbol).toBe('FUND_CLASS_A');
  });

  it('infers daily trades only from clear actions and a known signed position change', () => {
    const [data] = parseTradeFile('date,close,shares,action\n2026-01-01,95,0,HOLD\n2026-01-02,100,2,BUY\n2026-01-03,110,1,SELL');
    expect(data?.fills.map(f => [f.side, f.quantity])).toEqual([['buy', 2], ['sell', 1]]);
    expect(data?.basis).toBe('daily-reference');
    expect(() => parseTradeFile('date,close,shares,action\n2026-01-02,100,2,BUY')).toThrow(/row 2.*position|row 2.*trade/i);
    expect(() => parseTradeFile('date,close,shares,action\n2026-01-01,95,0,HOLD\n2026-01-02,100,2,SELL')).toThrow(/row 3/i);
  });

  it('uses daily_data in a JSON result only when no exact trades are available', () => {
    const [data] = parseTradeFile(JSON.stringify({ results: [{ ticker: 'UPRO', trades: [], daily_data: [
      { date: '2026-01-02', close: 50, buy_qty: 3, sell_qty: 0 },
    ] }] }));
    expect(data).toMatchObject({ symbol: 'UPRO', basis: 'daily-reference' });
    expect(data?.fills[0]).toMatchObject({ price: 50, quantity: 3, estimated: true });
  });

  it('rejects mixing daily estimates with exact fills in either row order', () => {
    const daily = { date: '2026-01-02', close: 100, buy_qty: 2, sell_qty: 0 };
    const exact = { date: '2026-01-03', side: 'sell', price: 110, quantity: 1 };
    expect(() => parseTradeFile(JSON.stringify([daily, exact]))).toThrow(/row 2.*mix/i);
    expect(() => parseTradeFile(JSON.stringify([exact, daily]))).toThrow(/row 2.*mix/i);
  });

  it('rejects equity summaries instead of inventing execution fills', () => {
    expect(() => parseTradeFile('date,total_equity,cash\n2026-01-02,1000,500')).toThrow(/trade|매매|체결/i);
    expect(() => parseTradeFile(JSON.stringify({ results: [{ ticker: 'TQQQ', total_return: 10 }] }))).toThrow(/trade|매매|체결/i);
    expect(() => parseTradeFile('date,close,shares\n2026-01-02,100,10')).toThrow(/trade|매매|체결/i);
  });

  it.each([
    ['0', '2', 'price'], ['-1', '2', 'price'], ['NaN', '2', 'price'],
    ['100', '0', 'quantity'], ['100', '-2', 'quantity'], ['100', 'Infinity', 'quantity'],
  ])('reports an invalid row for price %s and quantity %s', (price, quantity, field) => {
    expect(() => parseTradeFile(`time,side,price,quantity\n2026-01-02,buy,100,1\n2026-01-03,sell,${price},${quantity}`)).toThrow(new RegExp(`row 3.*${field}`, 'i'));
  });

  it('rejects missing data, unknown sides, malformed quotes, and invalid fees with row context', () => {
    for (const row of ['2026-01-02,hold,100,1,0', '2026-01-02,buy,,1,0', '2026-01-02,buy,100,1,-1']) {
      expect(() => parseTradeFile(`time,side,price,quantity,fee\n${row}`)).toThrow(/row 2/i);
    }
    expect(() => parseTradeFile('time,side,price,quantity,reason\n2026-01-02,buy,100,1,"unclosed')).toThrow(/row 2.*quot/i);
    expect(() => parseTradeFile('time,side,price,quantity\n2026-01-02,buy,100')).toThrow(/row 2/i);
  });

  it('interprets naive datetimes in the chosen zone and date-only rows at canonical UTC midnight', () => {
    const csv = 'time,side,price,quantity\n2026-01-02 09:30:00,buy,100,1\n2026-07-02 09:30:00,sell,101,1\n2026-01-02,buy,99,1';
    const [data] = parseTradeFile(csv, 'times.csv', { timeZone: 'America/New_York' });
    expect(data?.fills.map(f => f.time)).toEqual([1767364200000, 1782999000000, 1767312000000]);
    expect(data?.fills[2]?.day).toBe('2026-01-02');
    expect(parseTradeFile('time,side,price,quantity\n2026-01-02 09:30:00,buy,100,1')[0]?.fills[0]?.time).toBe(1767346200000);
    expect(parseTradeFile('time,side,price,quantity\n2026-01-02T09:30:00+09:00,buy,100,1')[0]?.fills[0]?.time).toBe(1767313800000);
  });

  it('rejects impossible dates and daylight-saving gaps rather than shifting a trade', () => {
    for (const date of ['2026-02-30', '2026-13-02', 'not-a-date', '2026-01-02T25:00:00Z']) {
      expect(() => parseTradeFile(`time,side,price,quantity\n${date},buy,100,1`)).toThrow(/row 2.*time|row 2.*date/i);
    }
    expect(() => parseTradeFile('time,side,price,quantity\n2026-03-08 02:30:00,buy,100,1', 'gap.csv', { timeZone: 'America/New_York' })).toThrow(/row 2.*time|row 2.*exist/i);
  });

  it('requires an explicit offset for the repeated daylight-saving hour', () => {
    expect(() => parseTradeFile('time,side,price,quantity\n2026-11-01 01:30:00,buy,100,1', 'fall.csv', { timeZone: 'America/New_York' })).toThrow(/row 2.*ambiguous/i);
    const [data] = parseTradeFile('time,side,price,quantity\n2026-11-01T01:30:00-04:00,buy,100,1\n2026-11-01T01:30:00-05:00,sell,101,1');
    expect(data?.fills.map(f => f.time)).toEqual([1793511000000, 1793514600000]);
  });

  it('caps file bytes and data row counts before preparing chart fills', () => {
    expect(() => parseTradeFile(' '.repeat(10 * 1024 * 1024 + 1))).toThrow(/10.*MB|size/i);
    expect(() => parseTradeFile('time,side,price,quantity\n' + '2026-01-02,buy,100,1\n'.repeat(100001))).toThrow(/100.?000|rows/i);
  });
});

describe('FIFO trade spans', () => {
  it('matches partial exits to the earliest entries without mutating fills', () => {
    const first = fill('first', 'buy', 100, 2, 1);
    const second = fill('second', 'buy', 110, 3, 2);
    const exit = fill('exit', 'sell', 120, 4, 3);
    const result = matchTradeLots([second, exit, first]);
    expect(result.closed).toEqual([
      { entry: first, exit, quantity: 2, side: 'long', grossPnl: 40 },
      { entry: second, exit, quantity: 2, side: 'long', grossPnl: 20 },
    ]);
    expect(result.open).toEqual([{ entry: second, quantity: 1, side: 'long' }]);
    expect(first.quantity).toBe(2);
    expect(second.quantity).toBe(3);
  });

  it('handles short covering, fractional reversals, and identical-time source order', () => {
    const sale = fill('sale', 'sell', 100, 1.5);
    const cover = fill('cover', 'buy', 90, 2);
    const saleAgain = fill('sale-again', 'sell', 95, .2);
    const result = matchTradeLots([sale, cover, saleAgain]);
    expect(result.closed).toEqual([
      { entry: sale, exit: cover, quantity: 1.5, side: 'short', grossPnl: 15 },
      { entry: cover, exit: saleAgain, quantity: .2, side: 'long', grossPnl: 1 },
    ]);
    expect(result.open).toEqual([{ entry: cover, quantity: .3, side: 'long' }]);
    expect(matchTradeLots([cover, sale]).closed[0]?.side).toBe('long');
  });

  it('retains genuine tiny lots and discards only floating-point cancellation residue', () => {
    const tiny = fill('tiny', 'buy', 1, 5e-13);
    expect(matchTradeLots([tiny]).open[0]?.quantity).toBe(5e-13);
    expect(matchTradeLots([fill('a', 'buy', 100, .1), fill('b', 'buy', 100, .2), fill('c', 'sell', 110, .3)]).open).toEqual([]);
  });
});

it('does not invent short entries when legacy long-only daily references omit initial holdings', () => {
  const sale=fill('initial-sale','sell',100,2,1),purchase=fill('known-buy','buy',90,1,2);
  const result=matchTradeLots([sale,purchase],{longOnly:true});
  expect(result.closed).toEqual([]);
  expect(result.open).toEqual([{entry:purchase,quantity:1,side:'long'}]);
});
