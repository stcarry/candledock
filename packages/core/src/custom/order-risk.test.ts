import {expect,it} from 'vitest';
import {createPaperAccount,executePaperSizedOrder,executePaperTarget,runBacktest} from './paper-engine.js';
const costs={feeBps:10,slippageBps:100,allowShort:false};
const strategy={kind:'macd-risk' as const,fast:2,slow:3,signal:2,takeProfitPct:5,stopLossPct:5};
const bars=(prices:number[])=>prices.map((p,i)=>({time:i*60000,open:p,high:p,low:p,close:p}));
const opts={initialCapital:1000,allocationPct:100,feeBps:0,slippageBps:0,allowShort:true,from:0,to:999999,strategy};
it('supports fractional quantities and10 quote-currency notional excluding fees at actual slipped price',()=>{
 const r=executePaperSizedOrder(createPaperAccount(100),'buy',{mode:'amount',value:10},100,1,costs);
 expect(r.fill?.price).toBe(101);expect(r.fill?.quantity).toBeCloseTo(10/101);expect(r.account.cash).toBeCloseTo(89.99);
 const q=executePaperSizedOrder(createPaperAccount(100),'buy',{mode:'quantity',value:.01},100,1,costs);expect(q.fill?.quantity).toBe(.01);
 expect(executePaperSizedOrder(createPaperAccount(1),'buy',{mode:'amount',value:10},100,1,costs).error).toBeTruthy();
});
it('uses fixed quantity or cash amount for entries and closes the complete position',()=>{
 for(const sizing of [{mode:'amount' as const,value:10},{mode:'quantity' as const,value:.01}]){
  const r=executePaperTarget(createPaperAccount(1000),1,100,1,{...costs,allocationPct:100,sizing});
  expect(r.fills[0]?.quantity).toBeCloseTo(sizing.mode==='amount'?10/101:.01);
  const flat=executePaperTarget(r.account,0,110,2,{...costs,allocationPct:100,sizing});expect(flat.account.position.quantity).toBe(0);
 }
});
it('takes profit at5% and does not reenter without a fresh MACD transition',()=>{
 const b=bars([100,100,106,110]);const r=runBacktest(b,{...opts,targets:[1,1,1,1]});
 expect(r.fills.map(f=>[f.side,f.price,f.reason])).toEqual([['buy',100,'entry'],['sell',106,'take-profit']]);expect(r.position.quantity).toBe(0);
});
it('handles entry-bar levels, conservative same-bar collisions and adverse gaps',()=>{
 const b=bars([100,100,100]);b[1]!.high=106;b[1]!.low=94;
 let r=runBacktest(b,{...opts,targets:[1,1,1]});expect(r.fills[1]).toMatchObject({price:95,reason:'stop-loss',time:60000});
 const gap=bars([100,100,90]);r=runBacktest(gap,{...opts,targets:[1,1,1]});expect(r.fills[1]).toMatchObject({price:90,reason:'stop-loss'});
});
it('supports adjustable short limits and validates percentages',()=>{
 const b=bars([100,100,97]);const r=runBacktest(b,{...opts,strategy:{...strategy,takeProfitPct:2},targets:[-1,-1,-1]});expect(r.fills[1]).toMatchObject({side:'buy',price:97,reason:'take-profit'});
 expect(()=>runBacktest(b,{...opts,strategy:{...strategy,stopLossPct:0}})).toThrow();
});
it('gives explicit allocation sizing precedence over the legacy percentage',()=>{
 const r=executePaperTarget(createPaperAccount(1000),1,100,1,{...costs,feeBps:0,slippageBps:0,allocationPct:0,sizing:{mode:'allocation',value:50}});
 expect(r.fills[0]?.quantity).toBe(5);
});
