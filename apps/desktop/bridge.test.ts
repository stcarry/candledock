import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
const source = () => readFileSync(new URL('./bridge.js', import.meta.url), 'utf8');
function harness() {
  const calls: unknown[] = [];
  const native = {permission:'default',fetch:async(path:string)=>({status:200,body:{requestedAt:123,data:{path}}}),notify:async(body:unknown)=>{calls.push(body);return true;},permissionRequest:async()=> 'granted'};
  const window = {__funnestPermission:'default',fetch:async(_input?:unknown)=>new Response('ordinary'),webkit:{messageHandlers:{desktop:{postMessage:async(body:{action:string;path?:string})=>{
    if(body.action==='market')return native.fetch(body.path!);
    if(body.action==='requestPermission')return native.permissionRequest();
    if(body.action==='notify')return native.notify(body);
    return 'default';
  }}}}};
  runInNewContext(source(),{window,URL,Response,EventTarget,Event,console,setTimeout}, {timeout:1000});
  return {window:window as typeof window & {Notification:{permission:string;requestPermission:()=>Promise<string>;new(title:string,options?:object):unknown}},calls,native};
}
it('routes relative market requests through native bridge and returns normal JSON Responses',async()=>{
 const {window}=harness();const r=await window.fetch('/api/history?symbol=AAPL' as never);
 expect(await r.json()).toEqual({requestedAt:123,data:{path:'/api/history?symbol=AAPL'}});
});
it('keeps non-market fetches unchanged and propagates market HTTP errors',async()=>{
 const {window,native}=harness();expect(await (await window.fetch('./asset' as never)).text()).toBe('ordinary');
 native.fetch=async()=>({status:502,body:{error:'offline'}} as never);
 const r=await window.fetch('/api/history' as never);expect(r.status).toBe(502);expect(await r.json()).toEqual({error:'offline'});
});
it('requests macOS notification permission and posts coalescible notifications only after permission',async()=>{
 const {window,calls}=harness();const N=window.Notification;
 expect(N.permission).toBe('default');new N('before');expect(calls).toHaveLength(0);
 expect(await N.requestPermission()).toBe('granted');expect(N.permission).toBe('granted');
 new N('Ready',{body:'200 Ready',tag:'AAPL|1D|123'});
 expect(calls).toEqual([{action:'notify',title:'Ready',body:'200 Ready',tag:'AAPL|1D|123'}]);
});
