import type {Bar} from '@funnest/charts';
import {createT} from './i18n';
export type PositionTarget = -1|0|1;
const DEFAULT_CODE_KO = `// ctx에는 현재 봉까지의 정보만 들어옵니다. return: long / short / flat / hold
const fast = ctx.sma(5), slow = ctx.sma(20);
if (ctx.crossAbove(fast, slow, ctx.sma(5, 1), ctx.sma(20, 1))) return 'long';
if (ctx.crossBelow(fast, slow, ctx.sma(5, 1), ctx.sma(20, 1))) return 'flat';
return 'hold';`;
const DEFAULT_CODE_EN = `// ctx only contains information up to the current bar. return: long / short / flat / hold
const fast = ctx.sma(5), slow = ctx.sma(20);
if (ctx.crossAbove(fast, slow, ctx.sma(5, 1), ctx.sma(20, 1))) return 'long';
if (ctx.crossBelow(fast, slow, ctx.sma(5, 1), ctx.sma(20, 1))) return 'flat';
return 'hold';`;
// The worker is serialized into a Blob and cannot reach t(): it embeds these Korean defaults and uses translated copies posted with the job.
const WORKER_KO = {
  wMaxBars: '코드 전략은 최대 10,000봉까지 실행할 수 있습니다.',
  wPeriod: '지표 기간은 1~10,000의 정수여야 합니다.',
  wFuture: '미래 봉은 읽을 수 없습니다.',
  wReturn: '{n}번째 봉: long / short / flat / hold를 반환해주세요.',
};
const t = createT({
  ko: {
    ...WORKER_KO,
    defaultCode: DEFAULT_CODE_KO,
    cCancelled: '코드 실행을 취소했습니다.',
    cTimeout: '코드 실행이 5초를 넘어 중단했습니다. 반복문을 확인해주세요.',
    cBadResponse: '코드 전략의 목표 포지션 응답이 올바르지 않습니다.',
    cRunFailed: '코드 전략을 실행하지 못했습니다.',
  },
  en: {
    wMaxBars: 'Code strategies can run on at most 10,000 bars.',
    wPeriod: 'Indicator period must be an integer from 1 to 10,000.',
    wFuture: 'Future bars cannot be read.',
    wReturn: 'Bar {n}: return long / short / flat / hold.',
    defaultCode: DEFAULT_CODE_EN,
    cCancelled: 'Code execution was cancelled.',
    cTimeout: 'Code execution was stopped after exceeding 5 seconds. Check your loops.',
    cBadResponse: 'The code strategy returned an invalid target position response.',
    cRunFailed: 'Could not run the code strategy.',
  },
});
/** Starter code shown in the editor, in the page language. */
export const defaultCode = () => t('defaultCode');
/** True for the untouched starter code in either language (so a language switch refreshes it). */
export const isDefaultCode = (source: string) => source === DEFAULT_CODE_KO || source === DEFAULT_CODE_EN;

// This function is serialized into an isolated classic worker, with no bundler/import dependencies.
function strategyWorker(defaults:Record<string,string>) {
  self.onmessage = (event:MessageEvent) => {
    try {
      const {source,bars,msgs:given}=event.data as {source:string;bars:Bar[];msgs?:Record<string,string>};
      const msgs=given??defaults;
      if(bars.length>10_000)throw Error(msgs.wMaxBars);
      const calculate=new Function('ctx',`"use strict";\n${source}`);
      const cache=new Map<string,number[]>();
      const values=(kind:string,period:number)=>{
        if(!Number.isInteger(period)||period<1||period>10_000)throw Error(msgs.wPeriod);
        const key=`${kind}:${period}`;if(cache.has(key))return cache.get(key)!;
        const out=Array<number>(bars.length).fill(NaN);let sum=0,gain=0,loss=0;
        for(let i=0;i<bars.length;i++){
          const close=bars[i]!.close;
          if(kind==='sma'){sum+=close;if(i>=period)sum-=bars[i-period]!.close;if(i>=period-1)out[i]=sum/period;}
          else if(kind==='ema')out[i]=i===0?close:2/(period+1)*close+(1-2/(period+1))*out[i-1]!;
          else if(kind==='rsi'&&i>0){const diff=close-bars[i-1]!.close;gain=i<=period?gain+Math.max(diff,0):gain*(period-1)/period+Math.max(diff,0)/period;loss=i<=period?loss+Math.max(-diff,0):loss*(period-1)/period+Math.max(-diff,0)/period;if(i===period){gain/=period;loss/=period;}if(i>=period)out[i]=loss===0?(gain===0?50:100):100-100/(1+gain/loss);}
        }
        cache.set(key,out);return out;
      };
      const safeBars=bars.map(b=>Object.freeze({...b}));
      const state:Record<string,unknown>={};
      const output:PositionTarget[]=[];let position:PositionTarget=0;
      for(let i=0;i<bars.length;i++){
        const read=(kind:string,period:number,offset=0)=>{if(!Number.isInteger(offset)||offset<0)throw Error(msgs.wFuture);return values(kind,period)[i-offset]??NaN;};
        const history=Object.freeze(safeBars.slice(0,i+1));
        const context=Object.freeze({bar:history[i],index:i,history,position,state,
          close:(offset=0)=>{if(!Number.isInteger(offset)||offset<0)throw Error(msgs.wFuture);return history[i-offset]?.close??NaN;},
          sma:(p:number,o=0)=>read('sma',p,o),ema:(p:number,o=0)=>read('ema',p,o),rsi:(p:number,o=0)=>read('rsi',p,o),
          crossAbove:(a:number,b:number,previousA:number,previousB:number)=>a>b&&previousA<=previousB,
          crossBelow:(a:number,b:number,previousA:number,previousB:number)=>a<b&&previousA>=previousB});
        const result=calculate(context);
        if(result==='long'||result===1)position=1;
        else if(result==='short'||result===-1)position=-1;
        else if(result==='flat'||result===0)position=0;
        else if(result!=='hold'&&result!==undefined&&result!==null)throw Error(msgs.wReturn!.replace('{n}',String(i+1)));
        output.push(position);
      }
      self.postMessage({targets:output});
    }catch(error){self.postMessage({error:String(error instanceof Error?error.message:error)});}
  };
}
export const codeWorkerSource=()=>`(${strategyWorker.toString()})(${JSON.stringify(WORKER_KO)});`;
const workerMessages=()=>({wMaxBars:t('wMaxBars'),wPeriod:t('wPeriod'),wFuture:t('wFuture'),wReturn:t('wReturn')});
export function runCodeStrategy(source:string,bars:readonly Bar[],signal?:AbortSignal):Promise<PositionTarget[]>{
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(new Blob([codeWorkerSource()],{type:'text/javascript'}));
    let worker:Worker;
    try{worker=new Worker(url);}catch(error){URL.revokeObjectURL(url);reject(error);return;}
    const cleanup=()=>{clearTimeout(timer);worker.terminate();URL.revokeObjectURL(url);signal?.removeEventListener('abort',cancel);};
    const cancel=()=>{cleanup();reject(new Error(t('cCancelled')));};
    const timer=setTimeout(()=>{cleanup();reject(new Error(t('cTimeout')));},5000);
    worker.onmessage=event=>{cleanup();const targets=event.data?.targets;if(event.data?.error)reject(new Error(event.data.error));else if(!Array.isArray(targets)||targets.length!==bars.length||targets.some(v=>v!==-1&&v!==0&&v!==1))reject(new Error(t('cBadResponse')));else resolve(targets);};
    worker.onerror=event=>{cleanup();reject(new Error(event.message||t('cRunFailed')));};
    signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return;}
    worker.postMessage({source,bars,msgs:workerMessages()});
  });
}
