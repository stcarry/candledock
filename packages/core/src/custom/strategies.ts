import type { Bar } from '../types.js';
import { calendarPeriod, isCalendarResolution } from './calendar-bars.js';
import { resolutionToMs } from '../resolution.js';
import { sma } from '../indicators/math.js';
import type { IndicatorParams } from '../indicators/definitions.js';

export function pineEma(values: ArrayLike<number>, period: number): Float64Array {
  const out = new Float64Array(values.length); const alpha=2/(Math.max(1,Math.round(period))+1);
  if (!values.length) return out;
  out[0]=values[0]!;
  for(let i=1;i<values.length;i++) out[i]=alpha*values[i]!+(1-alpha)*out[i-1]!;
  return out;
}
export interface MacdTrade {bar:number; name:'MacdLE'|'MacdSE'; quantity:number; price:number}
export function macdHistogram(bars:readonly Bar[], fast=12, slow=26, signal=9):Float64Array {
  const closes=Float64Array.from(bars,b=>b.close), f=pineEma(closes,fast), s=pineEma(closes,slow);
  const line=Float64Array.from(f,(v,i)=>v-s[i]!), sig=pineEma(line,signal);
  return Float64Array.from(line,(v,i)=>v-sig[i]!);
}
export function macdTrades(bars:readonly Bar[], fast=12, slow=26, signal=9):MacdTrade[] {
  const hist=macdHistogram(bars,fast,slow,signal);
  const trades:MacdTrade[]=[];let position=0;
  for(let i=1;i<bars.length-1;i++) {
    const target=hist[i]!>0 && hist[i-1]!<=0?1:hist[i]!<0 && hist[i-1]!>=0?-1:0;
    if(target && target!==position && Number.isFinite(bars[i+1]!.open)) {
      trades.push({bar:i+1,name:target===1?'MacdLE':'MacdSE',quantity:target-position,price:bars[i+1]!.open}); position=target;
    }
  }
  return trades;
}
export const FIVE_DEFAULTS:IndicatorParams={p1:5,p2:20,p3:200,p4:240,p5:365,watch3:true,watch4:true,watch5:true,showExtrema:true,showTouch:true,touchAlert:true,margin:.5};
export function fiveMa(bars:readonly Bar[], params:IndicatorParams={}) {
  const p={...FIVE_DEFAULTS,...params}, closes=Float64Array.from(bars,b=>b.close);
  const periods=[1,2,3,4,5].map(n=>Math.max(1,Math.round(Number(p[`p${n}`]))));
  const averages=periods.map(n=>sma(closes,n));
  const ready=[3,4,5].map((n,j)=>Uint8Array.from(bars,(b,i)=>p[`watch${n}`] && b.high>=averages[j+2]![i]!*.99 && b.low<=averages[j+2]![i]!*1.01?1:0));
  const touch=Uint8Array.from(bars,(_,i)=>Math.abs(averages[0]![i]!-averages[1]![i]!)<=averages[1]![i]!*Number(p.margin)/100?1:0);
  return {averages,periods,ready,touch};
}
export function visibleExtrema(bars:readonly Bar[], from:number,to:number):{high:number;low:number}|null {
  const first=Math.max(0,Math.ceil(from)),last=Math.min(bars.length-1,Math.floor(to));
  if(first>last)return null;let high=first,low=first;
  for(let i=first;i<=last;i++){if(bars[i]!.high>=bars[high]!.high)high=i;if(bars[i]!.low<=bars[low]!.low)low=i;}
  return {high,low};
}
/** The session belongs to the most recent trading day; older candles are confirmed. */
export function closedBars(bars:readonly Bar[],resolution:string,requestedAt:number,session?:{start:number;end:number},timezone='UTC'):Bar[] {
  if(isCalendarResolution(resolution)) {
    const currentPeriod = calendarPeriod(requestedAt,resolution,timezone);
    return bars.filter(bar => calendarPeriod(bar.time,resolution,timezone) < currentPeriod);
  }
  if(resolution==='1D') return bars.filter(b=>session ? b.time<session.start || (b.time<=session.end && requestedAt>=session.end) : b.time+86_400_000<=requestedAt);
  const duration = resolutionToMs(resolution);
  return bars.filter(b=>{
    if (b.endTime !== undefined) return b.endTime <= requestedAt;
    const end=b.time+duration;
    return (session&&b.time>=session.start&&b.time<session.end?Math.min(end,session.end):end)<=requestedAt;
  });
}
/** Advance even while notifications are muted: enabling them never replays history. */
export class AlertCursor {
  private last=new Map<string,number>();
  clear():void { this.last.clear(); }
  baseline(key:string,times:readonly number[]):void { if(times.length)this.last.set(key,Math.max(this.last.get(key)??-Infinity,...times)); }
  consume(key:string,times:readonly number[]):number[] {
    if(!times.length)return [];const newest=Math.max(...times),previous=this.last.get(key);
    this.last.set(key,Math.max(newest,previous??-Infinity));
    return previous===undefined?[]:times.filter(t=>t>previous);
  }
}
