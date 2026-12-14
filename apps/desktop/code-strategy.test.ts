import {runInNewContext} from 'node:vm';
import {it,expect} from 'vitest';
import {codeWorkerSource} from '../playground/src/code-strategy.js';
const bars=[10,11,12,9].map((close,i)=>({time:i,open:close,high:close,low:close,close}));
function run(source:string){let result:any;const self={onmessage:(_e:any)=>{},postMessage:(value:any)=>result=value};runInNewContext(codeWorkerSource(),{self});self.onmessage({data:{source,bars}});return result;}
it('code sees only immutable prefix history and preserves hold target',()=>{
 expect(run("if(ctx.history.length!==ctx.index+1)throw Error('future');if(ctx.index===1)return 'long';if(ctx.index===3)return 'flat';return 'hold';").targets).toEqual([0,1,1,0]);
 expect(run('ctx.history[0].close=999;').error).toMatch(/read only|readonly|Cannot assign/);
});
it('indicator helpers warm up and never permit future offsets',()=>{
 expect(run("return ctx.sma(2)>10?'long':'flat'").targets).toEqual([0,1,1,1]);
 expect(run('ctx.sma(2,-1)').error).toMatch(/미래/);
 expect(run("return 'buy now'").error).toMatch(/반환/);
});
