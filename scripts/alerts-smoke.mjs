// Deterministic browser integration: real chart/feed/notification wiring, synthetic market clock.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const page=await browser.newPage({locale:'ko-KR',viewport:{width:1200,height:800}});
await page.clock.install();
let count=380, fail=false;
const start=Date.now()-5*86_400_000;
await page.route('**/api/history?**',async route=>{
 if(fail){await route.fulfill({status:502,json:{error:'simulated offline'}});return;}
 const timestamps=Array.from({length:count},(_,i)=>(start+i*60_000)/1000);
 const prices=Array(count).fill(100);
 await route.fulfill({json:{requestedAt:start+count*60_000,data:{chart:{result:[{meta:{symbol:'AAPL',longName:'Apple (test fixture)',exchangeName:'NMS',exchangeTimezoneName:'America/New_York',currentTradingPeriod:{regular:{start:start/1000,end:(start+count*60_000)/1000}}},timestamp:timestamps,indicators:{quote:[{open:prices,high:prices,low:prices,close:prices,volume:prices}]}}]}}}});
});
await page.addInitScript(()=>{
 window.testNotifications=[];window.Notification=class{static permission='granted';static async requestPermission(){return 'granted';}constructor(title,options){window.testNotifications.push({title,options});}};
});
await page.goto('http://127.0.0.1:4328/?symbol=AAPL&resolution=1');
await page.waitForFunction(()=>window.chart?.bars.length===380);
await page.click('#notifications');
assert.equal(await page.evaluate(()=>testNotifications.length),0,'no historical alerts');
count++;await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===381);
await page.waitForFunction(()=>testNotifications.length===1);
assert.match(await page.evaluate(()=>testNotifications[0].options.body),/200.*Ready/);
assert.match(await page.evaluate(()=>testNotifications[0].options.body),/240.*Ready/);
assert.match(await page.evaluate(()=>testNotifications[0].options.body),/365.*Ready/);
assert.match(await page.evaluate(()=>testNotifications[0].options.body),/Touch/);
// Repeated snapshot of same close must not alert.
await page.clock.fastForward(60_001);await page.waitForTimeout(30);assert.equal(await page.evaluate(()=>testNotifications.length),1);
// Muting does not freeze price refresh or queue old alerts.
await page.click('#notifications');count++;await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===382);
assert.equal(await page.evaluate(()=>testNotifications.length),1);
await page.click('#notifications');count++;await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===383);await page.waitForFunction(()=>testNotifications.length===2);
// Parameters A -> B -> A, with a bar under each, must emit only each new close.
await page.evaluate(()=>{const c=chart.getIndicators().find(c=>c.type==='custom-five-ma');chart.updateIndicator(c.id,{params:{...c.params,margin:.6}});});
count++;await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===384);await page.waitForFunction(()=>testNotifications.length===3);
await page.evaluate(()=>{const c=chart.getIndicators().find(c=>c.type==='custom-five-ma');chart.updateIndicator(c.id,{params:{...c.params,margin:.5}});});
count++;await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===385);await page.waitForFunction(()=>testNotifications.length===4);
// Failed fresh snapshot cannot advance or emit notifications.
fail=true;count++;await page.clock.fastForward(60_001);await page.waitForTimeout(30);assert.equal(await page.evaluate(()=>testNotifications.length),4);assert.equal(await page.evaluate(()=>chart.bars.length),385);
fail=false;await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===386);await page.waitForFunction(()=>testNotifications.length===5);
console.log('Alerts integration PASS: baseline, combined signals, dedup, mute/refresh, settings round-trip, offline recovery');
await browser.close();
