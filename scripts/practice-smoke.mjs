import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const base=Date.UTC(2026,10,20), initial=base+380*60_000+30_000;
async function workerIdle(page){for(let i=0;i<100;i++){if(!page.workers().length)return;await new Promise(r=>setTimeout(r,20));}throw Error('strategy worker did not settle');}
async function setup(){
 const page=await browser.newPage({locale:'ko-KR',viewport:{width:1440,height:1000}});await page.clock.install({time:new Date(initial)});
 let count=381,requestedAt=initial,offline=false;
 await page.route('**/api/**',async route=>{
  if(offline){await route.fulfill({status:502,json:{error:'offline'}});return;}
  const timestamps=Array.from({length:count},(_,i)=>(base+i*60_000)/1000),prices=timestamps.map((_,i)=>count>381&&i>=380?200:100);
  await route.fulfill({json:{requestedAt,data:{chart:{result:[{meta:{symbol:'AAPL',longName:'Apple fixture',exchangeName:'NMS',exchangeTimezoneName:'America/New_York'},timestamp:timestamps,indicators:{quote:[{open:prices,high:prices,low:prices,close:prices,volume:prices}]}}]}}}});
 });
 await page.addInitScript(()=>{window.__funnestSelfTest=true;});
 await page.goto('http://127.0.0.1:4319/?symbol=AAPL&resolution=1');await page.waitForFunction(()=>window.chart?.bars.length===381);
 await page.click('#practice-toggle');await page.selectOption('#practice-strategy','code');
 const update=(n,time,failed=false)=>{count=n;requestedAt=time;offline=failed;};return {page,update};
}
{
 const {page,update}=await setup();await page.fill('#practice-code',"return ctx.index>=380?'long':'flat';");
 await page.clock.fastForward(50_000); // Start20s AFTER the signal's next open, but before the next poll.
 await page.click('#practice-start');assert.match(await page.textContent('#practice-live-state'),/연습 중/);
 update(382,base+381*60_000+30_000);await page.clock.fastForward(10_001);await page.waitForFunction(()=>chart.bars.length===382);await workerIdle(page);
 assert.equal(await page.evaluate(()=>chart.trading.executionList.length),0,'never backfill a trade from before the Start click');
 await page.click('#practice-stop');
 await page.evaluate(()=>chart.startReplay(chart.bars[100].time));await page.click('#practice-buy');assert.match(await page.textContent('#practice-message'),/과거 재생/);
 assert.equal(await page.evaluate(()=>chart.trading.executionList.length),0,'replay cannot create manual live fills');await page.close();
}
{
 const {page,update}=await setup();await page.fill('#practice-code',"return ctx.sma(2)>160?'long':'flat';");
 await page.clock.fastForward(50_000);await page.click('#practice-start');
 update(382,base+381*60_000+30_000);await page.clock.fastForward(10_001);await page.waitForFunction(()=>chart.bars.length===382);await workerIdle(page);
 update(383,base+382*60_000+30_000);await page.clock.fastForward(60_001);await page.waitForFunction(()=>chart.bars.length===383);
 await page.waitForFunction(()=>chart.trading.executionList.length===1);
 assert.equal(await page.evaluate(()=>chart.trading.executionList[0].time),base+382*60_000,'first fresh snapshot must finalize the stale partial candle used by SMA');
 update(383,base+382*60_000+30_000,true);await page.clock.fastForward(300_001);await page.waitForFunction(()=>document.getElementById('practice-live-state').textContent.includes('정지'));
 assert.match(await page.textContent('#practice-message'),/5분/,'offline watchdog stops without waiting for another successful snapshot');
 await page.close();
}
{
 const {page}=await setup();
 await page.click('#backtest-toggle');
 await page.fill('#practice-code',"return 'hold';");
 await page.click('#practice-backtest');
 await page.click('#practice-toggle');
 await page.click('#practice-start');
 assert.match(await page.textContent('#practice-live-state'),/연습 중/);
 await page.click('#backtest-toggle');
 await page.waitForFunction(()=>document.getElementById('practice-message').textContent.includes('백테스트 완료'));
 await page.click('#practice-toggle');
 assert.match(await page.textContent('#practice-live-state'),/연습 중/,'running a backtest leaves the live session running');
 await page.close();
}
await browser.close();console.log('Prospective practice integration PASS: no pre-start fills, finalized partial candles, replay exclusion, stale watchdog, and independent backtest panel');
