import {expect,it} from 'vitest';
import {createFuturesAccount, defaultFuturesSettings, futuresMetrics, futuresBreakEvenPrice, futuresLimitPrice, futuresOrder, futuresRisk, reduceFuturesLimit, reverseFuturesPosition, futuresPositionExitPrices, futuresPositionExitAtPrice, setFuturesPositionExits} from './futures-practice.js';

const config={...defaultFuturesSettings,margin:100,longLeverage:5,shortLeverage:3,feeBps:0,slippageBps:0};
const bar=(time:number,open:number,high:number,low:number,close:number)=>({time,open,high,low,close});

it('uses separate leverage for long and short and releases margin on partial close',()=>{
  const long=futuresOrder(createFuturesAccount(1000),{target:1},100,0,config).account;
  const short=futuresOrder(createFuturesAccount(1000),{target:-1},100,0,config).account;
  expect(long.paper.position.quantity).toBe(5);
  expect(short.paper.position.quantity).toBe(-3);
  const result=futuresOrder(long,{target:0,percent:50},110,60_000,config);
  expect(result.fills[0]?.quantity).toBe(2.5);
  expect(futuresMetrics(result.account,110)).toMatchObject({margin:50,wallet:1025,equity:1050});
});

it('uses the previous trailing peak, takes one partial exit and then closes the remainder',()=>{
  const plan={...config,partialTriggerPct:5,partialClosePct:50,trailingPct:2,trailingActivationPct:3};
  const opened=futuresOrder(createFuturesAccount(1000),{target:1},100,0,plan).account;
  const first=futuresRisk(opened,bar(60_000,100,110,99,109));
  expect(first.fills.map(fill=>fill.reason)).toEqual(['partial-tp']);
  const second=futuresRisk(first.account,bar(120_000,109,111,107,110));
  expect(second.fills.map(fill=>fill.reason)).toEqual(['trailing-stop']);
  expect(second.fills[0]?.price).toBeCloseTo(107.8);
  expect(second.account.paper.position.quantity).toBe(0);
});

it('caps the loss at the assigned isolated margin on an adverse liquidation gap',()=>{
  const opened=futuresOrder(createFuturesAccount(1000),{target:1},100,0,config).account;
  const result=futuresRisk(opened,bar(60_000,70,74,68,73));
  expect(result.fills[0]?.reason).toBe('liquidation');
  expect(futuresMetrics(result.account,73).wallet).toBeCloseTo(900);
});

it('honors bid and ask limits, gap improvement and the order placement time',()=>{
  const candle=bar(60_000,95,108,92,104);
  expect(futuresLimitPrice({target:1,price:100,placedAt:60_001},candle,120_000)).toBeNull();
  expect(futuresLimitPrice({target:1,price:100,placedAt:60_000},candle,120_000)).toBe(95);
  expect(futuresLimitPrice({target:-1,price:107,placedAt:50_000},candle,120_000)).toBe(107);
  expect(futuresLimitPrice({target:-1,price:110,placedAt:50_000},candle,120_000)).toBeNull();
  expect(futuresLimitPrice({target:-1,price:107,placedAt:50_000},candle,90_000)).toBeNull();
});

it('does not slip past a limit price and can fill multiple compatible orders',()=>{
  const settings={...config,slippageBps:50};
  const first=futuresOrder(createFuturesAccount(1000),{target:1,limit:true},100,1,settings);
  const second=futuresOrder(first.account,{target:1,limit:true},95,2,settings);
  expect(first.fills[0]?.price).toBe(100);
  expect(second.fills[0]?.price).toBe(95);
  expect(second.account.paper.position.quantity).toBeCloseTo(5+500/95);
  expect(second.account.position?.plan.slippageBps).toBe(50);
});

it('reverses exactly the open quantity using the opposite leverage and market costs',()=>{
  const long=futuresOrder(createFuturesAccount(1000),{target:1},100,1,config).account;
  const plan={...config,feeBps:5,slippageBps:20};
  const result=reverseFuturesPosition(long,110,2,plan);
  expect(result.fills.map(fill=>[fill.side,fill.quantity,fill.reason])).toEqual([
    ['sell',5,'reverse-short'],['sell',5,'short-entry'],
  ]);
  expect(result.account.paper.position.quantity).toBe(-5);
  expect(result.account.paper.position.averagePrice).toBeCloseTo(109.78);
  expect(result.account.position?.leverage).toBe(3);
});

it('keeps the original position if the reverse is disallowed, underfunded or would consume reserved margin',()=>{
  const long=futuresOrder(createFuturesAccount(101),{target:1},100,1,config).account;
  const attempts=[
    reverseFuturesPosition(long,100,2,{...config,direction:'long'}),
    reverseFuturesPosition(long,100,2,{...config,shortLeverage:1}),
    reverseFuturesPosition(long,100,2,{...config,shortLeverage:5},2),
  ];
  for(const result of attempts){
    expect(result.error).toBeTruthy();
    expect(result.account).toBe(long);
    expect(result.fills).toEqual([]);
  }
});

it('fills a limit close without slippage, only against the intended position and at most its remaining size',()=>{
  const long=futuresOrder(createFuturesAccount(1000),{target:1},100,1,{...config,slippageBps:50}).account;
  const order={target:-1 as const,quantity:2,openedAt:1};
  expect(reduceFuturesLimit(long,{...order,openedAt:2},110,2).fills).toEqual([]);
  expect(reduceFuturesLimit(long,{...order,target:1},110,2).fills).toEqual([]);
  const partial=reduceFuturesLimit(long,order,110,2);
  expect(partial.fills[0]).toMatchObject({quantity:2,price:110,reason:'limit-exit'});
  const close=reduceFuturesLimit(partial.account,{...order,quantity:10},111,3);
  expect(close.account.paper.position.quantity).toBe(0);
  expect(close.fills[0]?.quantity).toBeCloseTo(long.paper.position.quantity-2);
  expect(reduceFuturesLimit(close.account,order,112,4).fills).toEqual([]);
});

it('replaces the entry defaults for the current position and preserves absolute levels through partial closes',()=>{
  const plan={...config,takeProfitPct:5,stopLossPct:5};
  const long=futuresOrder(createFuturesAccount(1000),{target:1},100,0,plan).account;
  expect(futuresPositionExitPrices(long)).toEqual({takeProfit:105,stopLoss:95});
  const edited=setFuturesPositionExits(long,{takeProfit:118,stopLoss:102},108,61_000);
  expect(futuresPositionExitPrices(edited)).toEqual({takeProfit:118,stopLoss:102});
  const partial=futuresOrder(edited,{target:0,percent:50},108,62_000,plan).account;
  expect(futuresPositionExitPrices(partial)).toEqual({takeProfit:118,stopLoss:102});
  const result=futuresRisk(partial,bar(120_000,107,110,101,103));
  expect(result.fills[0]).toMatchObject({reason:'stop-loss',price:102,quantity:2.5});
  expect(result.account.position).toBeNull();
});

it('checks the current-price side, and clears one protection independently on a short',()=>{
  const plan={...config,takeProfitPct:5,stopLossPct:5};
  const short=futuresOrder(createFuturesAccount(1000),{target:-1},100,0,plan).account;
  expect(()=>setFuturesPositionExits(short,{takeProfit:101},100,1)).toThrow();
  expect(()=>setFuturesPositionExits(short,{stopLoss:99},100,1)).toThrow();
  expect(()=>setFuturesPositionExits(short,{takeProfit:NaN},100,1)).toThrow();
  const edited=setFuturesPositionExits(short,{takeProfit:94,stopLoss:null},100,1);
  expect(futuresPositionExitPrices(edited)).toEqual({takeProfit:94,stopLoss:null});
  expect(futuresRisk(edited,bar(60_000,100,106,96,101)).fills).toEqual([]);
  expect(futuresPositionExitAtPrice(edited,93,60_001).fills[0]).toMatchObject({price:93,reason:'take-profit'});
  const reversed=reverseFuturesPosition(edited,100,60_002,plan).account;
  expect(futuresPositionExitPrices(reversed)).toEqual({takeProfit:105,stopLoss:95});
});

it('only uses prices after a protection edit and lets a stricter trailing stop take precedence',()=>{
  const plan={...config,trailingPct:2,trailingActivationPct:4};
  const long=futuresOrder(createFuturesAccount(1000),{target:1},100,0,plan).account;
  const edited=setFuturesPositionExits(long,{takeProfit:110,stopLoss:93},100,70_000);
  expect(futuresRisk(edited,bar(60_000,100,113,92,100)).fills).toEqual([]);
  expect(futuresPositionExitAtPrice(edited,111,69_999).fills).toEqual([]);
  expect(futuresPositionExitAtPrice(edited,111,70_001).fills[0]).toMatchObject({price:111,reason:'take-profit'});
  const peaked=futuresRisk(edited,bar(120_000,100,108,99,107)).account;
  const result=futuresRisk(peaked,bar(180_000,107,108,104,105));
  expect(result.fills[0]?.reason).toBe('trailing-stop');
});


it.each([1,-1] as const)('shows a break-even price where closing the remainder of a %s nets zero after costs',side=>{
  const plan={...config,feeBps:8,slippageBps:3};
  const open=futuresOrder(createFuturesAccount(1000),{target:side},100,0,plan).account;
  const partial=futuresOrder(open,{target:0,percent:50},100+side*2,60_000,plan).account;
  const price=futuresBreakEvenPrice(partial);
  expect(price).not.toBeNull();
  const closed=futuresOrder(partial,{target:0},price!,120_000,plan).account;
  expect(closed.paper.realizedPnl).toBeCloseTo(0,10);
  expect(futuresBreakEvenPrice(closed)).toBeNull();
});
