// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import type {Chart} from '@funnest/charts';
import type {MarketDatafeed} from './market-datafeed';
import type {TradeReview} from './trade-review';
import type {EngineResult} from './backtest-feed';
import {createT} from './i18n';
const t=createT({
 ko:{noWindow:'백테스트 전용 창은 CandleDock 맥 앱에서 사용할 수 있습니다.',label:'백테스트 복기',selectAria:'복기할 백테스트 종목',apply:'이 종목 복기',live:'실시간 차트로 돌아가기',
  status:'일봉 · 엔진 입력 가격 · 실시간 갱신 없음',statusItem:'{ticker} · 일봉 · 엔진 입력 가격 · 실시간 갱신 없음',noData:'종목별 가격 데이터가 없습니다.'},
 en:{noWindow:'The dedicated backtest window is only available in the CandleDock Mac app.',label:'Backtest review',selectAria:'Backtest symbol to review',apply:'Review this symbol',live:'Back to live chart',
  status:'Daily · engine input prices · no live updates',statusItem:'{ticker} · Daily · engine input prices · no live updates',noData:'No per-symbol price data.'},
});
export function mountLegacyReview(chart:Chart,feed:MarketDatafeed,review:TradeReview,ready:Promise<unknown>){
 const host=(window as any).webkit?.messageHandlers.desktop;
 const open=document.getElementById('full-backtest')!;
 open.onclick=()=>{if(host)void host.postMessage({action:'openBacktest'});else alert(t('noWindow'));};
 const bar=document.createElement('div');bar.hidden=true;bar.className='legacy-review-bar';
 const label=document.createElement('strong');label.textContent=t('label');
 const select=document.createElement('select');select.setAttribute('aria-label',t('selectAria'));select.id='legacy-result';
 const apply=document.createElement('button');apply.textContent=t('apply');
 const live=document.createElement('button');live.textContent=t('live');
 const status=document.createElement('span');status.setAttribute('role','status');status.textContent=t('status');
 bar.append(label,select,apply,live,status);document.querySelector('.feedbar')!.after(bar);
 let results:EngineResult[]=[],generation=0,liveSymbol='AAPL';
 const show=async()=>{
  const current=++generation,item=results[Number(select.value)];if(!item)return;
  apply.disabled=true;
  try{
   const symbol=feed.registerBacktest(item);
   await chart.setSymbol(symbol,'1D');if(current!==generation)return;
   review.importText(JSON.stringify({results:[{ticker:symbol,name:item.name||item.ticker,trades:item.trades??[],daily_data:item.daily_data??[]}]}),'backtest-result.json');
   await review.apply();
   if(current===generation)status.textContent=t('statusItem',{ticker:item.ticker});
  }catch(error){if(current===generation)status.textContent=String(error);}
  finally{if(current===generation)apply.disabled=false;}
 };
 apply.onclick=()=>{void show();};select.onchange=()=>{void show();};
 live.onclick=()=>{generation++;bar.hidden=true;void chart.setSymbol(liveSymbol,'1D');};
 (window as any).receiveLegacyBacktest=async(result:{results:EngineResult[]})=>{
  const received=++generation;await ready;if(received!==generation)return;
  if(!chart.symbolInfo?.symbol.startsWith('BACKTEST:'))liveSymbol=chart.symbolInfo?.symbol||'AAPL';
  results=result.results.filter(r=>r.chart_data?.length);select.replaceChildren();
  results.forEach((r,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=r.name?`${r.ticker} · ${r.name}`:r.ticker;select.append(option);});
  bar.hidden=false;if(!results.length){status.textContent=t('noData');return;}
  select.value='0';await show();
 };
}
