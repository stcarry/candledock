import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const page=await browser.newPage({locale:'ko-KR'});
await page.route('**/api/history?**',async route=>{
 if(new URL(route.request().url()).searchParams.get('symbol')==='MSFT')await new Promise(r=>setTimeout(r,150));
 const first=Date.UTC(2025,0,1),prices=Array(381).fill(100);
 return route.fulfill({json:{requestedAt:Date.now(),data:{chart:{result:[{meta:{symbol:'AAPL',longName:'fixture',exchangeName:'NMS',exchangeTimezoneName:'UTC'},timestamp:prices.map((_,i)=>(first+i*86400000)/1000),indicators:{quote:[{open:prices,high:prices,low:prices,close:prices,volume:prices}]}}]}}}});
});
await page.goto('http://127.0.0.1:4319/?symbol=AAPL');await page.waitForFunction(()=>window.chart?.bars.length>365);
await page.evaluate(async()=>{tradeReview.importText('date,action,price,qty,ticker\n2024-12-01,BUY,1000,2,AAPL\n2026-01-01,SELL,1100,2,AAPL','trades.csv');await tradeReview.apply();});
await page.locator('#review-rows tr').first().click();await page.waitForTimeout(100);
assert.ok(await page.evaluate(()=>chart.mainScale.max>=1100),'selected fill prices must be visible beyond the candle Y range');
const state=await page.evaluate(()=>tradeReview.readState());assert.equal(state.closed[0].side,'long');assert.equal(state.closed[0].entry.price,1000);assert.equal(state.open.length,0,'missing history must not turn closing Sell into a Short');
await page.evaluate(async()=>{
 tradeReview.importText(JSON.stringify({results:[{ticker:'MSFT',trades:[{date:'2026-01-01',action:'BUY',price:1000,qty:1}]},{ticker:'NVDA',trades:[{date:'2026-01-01',action:'BUY',price:2000,qty:1}]}]}),'results.json');
 document.getElementById('review-symbol').value='MSFT';const first=tradeReview.apply();document.getElementById('review-dataset').value='1';document.getElementById('review-symbol').value='NVDA';const second=tradeReview.apply();await Promise.all([first,second]);
});
const latest=await page.evaluate(()=>tradeReview.readState());assert.equal(latest.symbol,'NVDA');assert.equal(latest.open[0].entry.price,2000,'superseded import must never attach another symbol’s executions');
await page.evaluate(async()=>{tradeReview.importText('date,action,price,qty,ticker\n2024-12-01,BUY,1000,2,AAPL','holding.csv');document.getElementById('review-symbol').value='AAPL';await tradeReview.apply();});
await page.waitForTimeout(100);const holding=await page.evaluate(()=>tradeReview.readState());assert.equal(holding.shownCount,0);assert.equal(holding.open.length,1);assert.ok(await page.evaluate(()=>chart.mainScale.max>=1000));
const blue=await page.evaluate(()=>{const y=chart.mainScale.priceToY(1000);let count=0;for(const canvas of document.querySelectorAll('canvas')){const ctx=canvas.getContext('2d'),ratio=canvas.width/canvas.clientWidth;if(!ctx||!ratio)continue;const row=Math.round(y*ratio);if(row<4||row>=canvas.height-4)continue;const data=ctx.getImageData(0,row-3,canvas.width,7).data;for(let i=0;i<data.length;i+=4)if(Math.abs(data[i]-49)<8&&Math.abs(data[i+1]-130)<8&&Math.abs(data[i+2]-246)<8&&data[i+3]>100)count++;}return count;});assert.ok(blue>100,`blue pixels=${blue}; a pre-history open lot must still paint its entry-price holding line`);
await page.evaluate(async()=>{tradeReview.importText('date,action,price,qty,ticker\n2026-01-01,BUY,1000,2,MSFT','trades.csv');document.getElementById('review-symbol').value='MSFT';const applying=tradeReview.apply();tradeReview.showInternal();await applying;});assert.equal(await page.evaluate(()=>tradeReview.readState().mode),'internal','switching to internal must cancel pending import view');
await browser.close();console.log('Trade review integration PASS: complete-source FIFO, selected offscale prices');
