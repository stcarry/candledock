import {expect,it} from 'vitest';
import {evaluateAlert, type Rule} from './telegram-rules';
const base={id:'1',symbol:'AAPL',resolution:'1D',enabled:true,direction:'both'} as const;
const bar=(time:number,close:number,low=close,high=close)=>({time,close,open:close,low,high});
const snapshot=(bars:ReturnType<typeof bar>[],requestedAt:number)=>({...base,bars,requestedAt});
it('starts from a baseline and detects a newly extended wick once per candle',()=>{
 const rule:Rule={...base,kind:'price',mode:'touch',price:100};
 const a=snapshot([bar(0,95,90,99)],10);
 const b=snapshot([bar(0,96,90,101)],20);
 expect(evaluateAlert(rule,undefined,a)).toEqual([]);
 expect(evaluateAlert(rule,a,b)).toHaveLength(1);
 expect(evaluateAlert(rule,b,snapshot(b.bars,30))).toEqual([]);
});
it('waits for a closed bar and checks only the chosen cross direction',()=>{
 const day=86_400_000;
 const rule:Rule={...base,kind:'price',mode:'close',price:100,direction:'up'};
 const a=snapshot([bar(0,95),bar(day,110)],day+10);
 expect(evaluateAlert(rule,undefined,a)).toEqual([]);
 expect(evaluateAlert(rule,a,snapshot(a.bars,2*day-1))).toEqual([]);
 expect(evaluateAlert(rule,a,snapshot(a.bars,2*day))).toHaveLength(1);
 expect(evaluateAlert({...rule,direction:'down'},a,snapshot(a.bars,2*day))).toEqual([]);
});
it('uses MACD histogram crosses with the requested bar confirmation',()=>{
 const day=86_400_000;
 const rule:Rule={...base,kind:'macd',mode:'close',fast:2,slow:4,signal:2};
 const a=snapshot([bar(0,5),bar(day,4),bar(2*day,7)],2*day+10);
 expect(evaluateAlert(rule,a,snapshot(a.bars,3*day-1))).toEqual([]);
 expect(evaluateAlert(rule,a,snapshot(a.bars,3*day))[0]?.label).toContain('LONG');
 expect(evaluateAlert({...rule,mode:'live'},snapshot(a.bars.slice(0,-1),2*day),a)[0]?.label).toContain('LONG');
});

it('validates MCP drafts before they can enter the app alert list',async()=>{
 const {isQueuedAlert}=await import('./telegram-rules');
 const draft={...base,id:'b9d74919-6b71-4602-808a-5b284a182fb6',kind:'macd',mode:'close',resolution:'3',extendedHours:true,fast:12,slow:26,signal:9};
 expect(isQueuedAlert(draft)).toBe(true);
 expect(isQueuedAlert({...draft,fast:26})).toBe(false);
 expect(isQueuedAlert({...draft,resolution:'1D'})).toBe(false);
 expect(isQueuedAlert({...draft,symbol:'../outside'})).toBe(false);
});
