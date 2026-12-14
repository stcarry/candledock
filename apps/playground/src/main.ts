// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import {formulaIndicators} from './indicator-formula';
import {mountCustomIndicators} from './custom-indicator-control';
import {mountIndicatorFavorites} from './indicator-favorites';
import {EXTENDED_HOURS_KEY, mountExtendedHours} from './extended-hours-control';
import {mountTelegramAlerts} from './telegram-alerts';
import {isReviewLayout,saveLiveLayout} from './live-layout';
import {mountLegacyReview} from './legacy-review';
import { AlertCursor, closedBars, fiveMa, fiveMaDefinition, macdStrategyDefinition, visibleExtrema } from '@funnest/charts';
import { createTradingChart } from '@funnest/charts-ui';
import { type Snapshot } from './datafeeds/yahoo';
import {DEFAULT_MARKET_SYMBOLS,marketForSymbol,MarketDatafeed} from './market-datafeed';
import {mountPracticePanel} from './practice-panel';
import {mountTradeReview} from './trade-review';
import { mountMarketBar } from './site/market-bar';
import { mountStatusBar } from './site/status-bar';
import './site/site.css';
import {mountLineManager} from './line-manager';
import {applyAppStrings,osName,t} from './app-strings';
import {getLang,intlLocale,setLang} from './i18n';
const $=(id:string)=>document.getElementById(id)!;
const toast=(text:string)=>{$('toast').textContent=text;$('toast').dataset.show='true';setTimeout(()=>$('toast').dataset.show='false',6000);};
applyAppStrings();
const feed=new MarketDatafeed();
feed.stock.extendedHours=localStorage.getItem(EXTENDED_HOURS_KEY)==='on';
const darkQuery=matchMedia('(prefers-color-scheme: dark)');
const setTheme=(dark:boolean)=>{document.documentElement.dataset.theme=dark?'dark':'light';$('theme').textContent=dark?t('themeLight'):t('themeDark');};
setTheme(localStorage.getItem('fnc-theme')?localStorage.getItem('fnc-theme')==='dark':darkQuery.matches);
$('theme').onclick=()=>{setTheme(document.documentElement.dataset.theme!=='dark');localStorage.setItem('fnc-theme',document.documentElement.dataset.theme!);};
const params=new URLSearchParams(location.search);

const desktop=window as Window & {__funnestPracticeWindow?:{symbol:string;resolution:string};__funnestSelfTest?:boolean;__funnestDesktop?:boolean;webkit?:{messageHandlers:{desktop:{postMessage(message:unknown):Promise<unknown>}}}};
const nativePractice=desktop.__funnestPracticeWindow;
const practiceWorkspace=!!nativePractice||params.get('workspace')==='practice';
if(practiceWorkspace){
  document.body.dataset.workspace='practice';
  document.title=t('practiceTitle');
  $('app-title').textContent=t('practiceHeading');
}

const widget=createTradingChart($('chart'),{
  datafeed:feed,locale:getLang(),symbol:nativePractice?.symbol??params.get('symbol')??(practiceWorkspace?'BINANCE-PERP:BTCUSDT':'AAPL'),resolution:nativePractice?.resolution??params.get('resolution')??(practiceWorkspace?'15':'1D'),
  storageKey:practiceWorkspace?'funnest-paper-local':'funnest-local',historyBatchSize:1000,
  attribution:true,indicatorDefinitions:[macdStrategyDefinition,fiveMaDefinition,...formulaIndicators],settings:{highLowMarkers:false},
  favoriteIntervals:['1','3','5','15','30','60','1D','1W','1M'],
  theme:{background:'var(--bg)',surface:'var(--surface)',text:'var(--text)',textSecondary:'var(--text-2)',grid:'var(--grid)',border:'var(--border)',crosshair:'var(--text-2)',up:'var(--up)',down:'var(--down)',fontFamily:'-apple-system, BlinkMacSystemFont, sans-serif'},
});
const {chart}=widget;Object.assign(window,{widget,chart});
const visibility = document.querySelector<HTMLDetailsElement>('#indicator-visibility')!;
const visibilityTrigger = visibility.querySelector('summary')!;
$('chart').querySelector('.fnc-stage')!.append(visibility);
function positionIndicatorMenu() {
  const {width,plotWidth} = chart.layout;
  visibility.style.right = `${Math.max(0,width-plotWidth)+8}px`;
}
chart.on('layoutChange',positionIndicatorMenu);
positionIndicatorMenu();
document.addEventListener('pointerdown',event=>{
  if (visibility.open && event.target instanceof Node && !visibility.contains(event.target)) visibility.open=false;
});
visibility.addEventListener('keydown',event=>{
  if (event.key!=='Escape'||!visibility.open) return;
  event.stopPropagation();
  visibility.open=false;
  visibilityTrigger.focus();
});
mountLineManager(chart);
mountExtendedHours(widget,feed.stock,toast);
if(!practiceWorkspace)mountTelegramAlerts(chart,()=>feed.stock.extendedHours);
const drawingTools = document.querySelector<HTMLDetailsElement>('#drawing-tools')!;
const drawingTrigger = drawingTools.querySelector('summary')!;
document.addEventListener('pointerdown',event=>{
  if(drawingTools.open&&event.target instanceof Node&&!drawingTools.contains(event.target))drawingTools.open=false;
});
drawingTools.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!drawingTools.open)return;
  event.stopPropagation();
  drawingTools.open=false;
  drawingTrigger.focus();
});
drawingTools.querySelector('.drawing-tools-list')!.addEventListener('click',event=>{
  if(!(event.target instanceof Element)||!event.target.closest('button'))return;
  drawingTools.open=false;
  if(event.target.closest('#stroke-drawing'))drawingTrigger.focus();
});
const strokeButton = $('stroke-drawing');
let strokeDrawing = localStorage.getItem('fnc-stroke-drawing') !== 'off';
function syncStrokeDrawing() {
  chart.setStrokeDrawing(strokeDrawing);
  strokeButton.setAttribute('aria-pressed', String(strokeDrawing));
}
syncStrokeDrawing();
strokeButton.onclick = () => {
  strokeDrawing = !strokeDrawing;
  localStorage.setItem('fnc-stroke-drawing', strokeDrawing ? 'on' : 'off');
  syncStrokeDrawing();
  if (strokeDrawing) toast(t('strokeToast'));
};
const tradeReview=mountTradeReview(chart);Object.assign(window,{tradeReview});
mountMarketBar(widget);mountStatusBar(widget,{timeZone:'Asia/Seoul',zoneLabel:'KST'});
const cursor=new AlertCursor();
let notificationsOn=localStorage.getItem('fnc-notifications')==='true';
function updateNotificationButton(){const permission='Notification' in window?Notification.permission:'unsupported';$('notifications').textContent=notificationsOn&&permission==='granted'?t('notificationsOn'):t('notificationsOff');$('notifications').setAttribute('aria-pressed',String(notificationsOn&&permission==='granted'));}
updateNotificationButton();
$('notifications').onclick=async()=>{
  if(!('Notification' in window)){toast(t('notifyUnsupported'));return;}
  if(Notification.permission==='denied'){toast((window as Window & {__funnestDesktop?:boolean}).__funnestDesktop?t('notifyDeniedDesktop',{os:osName()}):t('notifyDeniedBrowser',{os:osName()}));return;}
  if(Notification.permission!=='granted')await Notification.requestPermission();
  notificationsOn=Notification.permission==='granted'&&!notificationsOn;localStorage.setItem('fnc-notifications',String(notificationsOn));updateNotificationButton();
  if(notificationsOn)toast(t('notifyEnabled'));
};
function notify(title:string,body:string,tag:string){if(notificationsOn&&'Notification' in window&&Notification.permission==='granted')new Notification(title,{body,tag});}
let latestSnapshot:Snapshot|null=null;
const enableIndicatorMenu = mountIndicatorFavorites(chart);
mountCustomIndicators(chart,visibility);
function openPracticeWindow() {
  const current=chart.symbolInfo?.symbol;
  const symbol=current&&!current.startsWith('BACKTEST:')?current:'BINANCE-PERP:BTCUSDT';
  const resolution=chart.currentResolution??'15';
  if(desktop.__funnestDesktop){
    void desktop.webkit?.messageHandlers.desktop.postMessage({action:'openPractice',symbol,resolution}).catch(error=>toast(String(error)));
  }else{
    const url=new URL(location.href);
    url.search=new URLSearchParams({workspace:'practice',symbol,resolution}).toString();
    window.open(url,'funnest-practice','popup,width=1400,height=950');
  }
}
const practice=mountPracticePanel(chart,tradeReview,feed,
  {standalone:practiceWorkspace,openWindow:openPracticeWindow,inlineTest:desktop.__funnestSelfTest===true});

chart.on('loadingChange',loading=>{if(loading){cursor.clear();latestSnapshot=null;}});
feed.onStatus=text=>$('feed-status').textContent=chart.symbolInfo?.symbol.startsWith('BACKTEST:')?t('backtestFeedStatus'):text;
chart.on('error',error=>{$('feed-status').textContent=t('feedFailed',{error:String(error)});console.warn(error);toast(t('feedFailedToast'));});
feed.onSnapshot=(s:Snapshot)=>{
  if(chart.symbolInfo?.symbol!==s.symbol||chart.currentResolution!==s.resolution)return;
  latestSnapshot=s;
  void practice.onSnapshot(s);
  if(practiceWorkspace)return;
  const bars=closedBars(s.bars,s.resolution,s.requestedAt,s.session,s.timezone);
  const combined=new Map<number,Set<string>>();
  for(const config of chart.getIndicators().filter(x=>x.type==='custom-five-ma')){
    const key=`${s.symbol}|${s.resolution}|${config.id}`;
    const times=cursor.consume(key,bars.map(b=>b.time));
    if(config.visible===false||chart.replay.active)continue;
    const r=fiveMa(bars,config.params);
    for(const time of times){const i=bars.findIndex(b=>b.time===time),parts=combined.get(time)??new Set<string>();
      r.ready.forEach((v,j)=>{if(v[i])parts.add(t('readyLine',{period:r.periods[j+2]!}));});
      if(config.params.touchAlert&&r.touch[i])parts.add(`${r.periods[0]}/${r.periods[1]} Touch (±${config.params.margin}%)`);
      if(parts.size)combined.set(time,parts);
    }
  }
  for(const [time,parts] of combined)notify(t('confirmedBar',{symbol:s.symbol,resolution:s.resolution}),[new Date(time).toLocaleString(intlLocale()),...parts].join('\n'),`${s.symbol}|${s.resolution}|${time}`);
};
// The extrema are recomputed each frame from both edges of the visible window.
chart.addOverlay({render:({painter:p,coords:c})=>{
  if(!chart.getIndicators().some(x=>x.type==='custom-five-ma'&&x.visible!==false&&x.params.showExtrema))return;
  const b=chart.bars,e=visibleExtrema(b,chart.timeScale.visibleRange().from,chart.timeScale.visibleRange().to);if(!e)return;
  const close=b.at(-1)!.close;
  p.ctx.save();p.ctx.font='600 11px -apple-system, sans-serif';
  for(const [idx,high] of [[e.high,true],[e.low,false]] as const){
    const price=high?b[idx]!.high:b[idx]!.low,pct=price?(close-price)/price*100:0;
    const text=`${high?t('high'):t('low')} ${c.formatPrice(price)} (${pct>=0?'+':''}${pct.toFixed(2)}%)`;
    const width=p.measure(text)+14,x=Math.max(4,Math.min(c.plotWidth-width-4,c.timeToX(b[idx]!.time)-width/2));
    const y=Math.max(14,Math.min(c.height-14,c.priceToY(price)+(high?-17:17)));
    p.roundRect(x,y-11,width,22,5,high?'#dc3545':'#2563eb');p.text(text,x+7,y,'#ffffff');
  }p.ctx.restore();
}});
const lastParams=new Map<string,string>();
chart.on('indicatorsChange',()=>{
  for(const c of chart.getIndicators().filter(c=>c.type==='custom-five-ma')){
    const signature=JSON.stringify(c.params);
    if(lastParams.get(c.id)!==signature&&latestSnapshot){
      const s=latestSnapshot;
      cursor.baseline(`${s.symbol}|${s.resolution}|${c.id}`,closedBars(s.bars,s.resolution,s.requestedAt,s.session,s.timezone).map(b=>b.time));
    }
    lastParams.set(c.id,signature);
  }
});
$('locale').textContent=t('languageName');$('locale').onclick=()=>{if(document.getElementById('practice-start')?.hasAttribute('disabled')){toast(t('langSwitchBlocked'));return;}setLang(getLang()==='ko'?'en':'ko');};
let kr=true;$('direction').onclick=()=>{kr=!kr;const s=document.documentElement.style;s.setProperty('--up',kr?'#f04452':'#12b886');s.setProperty('--down',kr?'#3182f6':'#f04452');$('direction').textContent=kr?t('upRed'):t('upGreen');};
$('reload').onclick=()=>{if(chart.symbolInfo&&chart.currentResolution)void widget.setSymbol(chart.symbolInfo.symbol,chart.currentResolution).catch(e=>toast(String(e)));};
const LAYOUT_KEY=practiceWorkspace?'funnest-paper-layout-v1':'funnest-personal-layout-v1';
const RSI_ADDED_KEY = 'fnc-rsi-default-added';
const BOLLINGER_ADDED_KEY = 'fnc-bollinger-default-added';
let saved:unknown=null;
try{const raw=localStorage.getItem(LAYOUT_KEY);if(raw)saved=JSON.parse(raw);if(isReviewLayout(saved))saved=null;}catch{toast(t('layoutReadFailed'));}
const restore=saved?widget.load(saved).then(async()=>{
  if(nativePractice)await widget.setSymbol(nativePractice.symbol,nativePractice.resolution);
  else if(params.has('symbol'))await widget.setSymbol(params.get('symbol')!,params.get('resolution')??'1D');
}):Promise.resolve();
const chartReady=restore.catch(e=>{saved=null;toast(t('layoutRestoreFailed',{error:String(e)}));}).finally(()=>{
  if(!saved){chart.addIndicator('macd-strategy');chart.addIndicator('custom-five-ma');}
  const persistLayout = () => saveLiveLayout(localStorage, LAYOUT_KEY, widget.save());
  if (!saved || !localStorage.getItem(BOLLINGER_ADDED_KEY)) {
    if (!chart.getIndicators().some(indicator => indicator.type === 'bb')) chart.addIndicator('bb');
    persistLayout();
    localStorage.setItem(BOLLINGER_ADDED_KEY, 'true');
  }
  if (!saved || !localStorage.getItem(RSI_ADDED_KEY)) {
    if (!chart.getIndicators().some(indicator=>indicator.type==='rsi')) chart.addIndicator('rsi');
    persistLayout();
    localStorage.setItem(RSI_ADDED_KEY,'true');
  }
  enableIndicatorMenu();
  chart.on('stateChange', persistLayout);
});

if(!practiceWorkspace)mountLegacyReview(chart,feed,tradeReview,chartReady);

const sourceSelect=document.getElementById('market-source') as HTMLSelectElement;
sourceSelect.onchange=()=>{
  const market=sourceSelect.value as keyof typeof DEFAULT_MARKET_SYMBOLS;
  void widget.setSymbol(DEFAULT_MARKET_SYMBOLS[market],chart.currentResolution??'1D').catch(error=>{
    sourceSelect.value=marketForSymbol(chart.symbolInfo?.symbol??'');
    toast(String(error));
  });
};
chart.on('symbolChange',info=>{sourceSelect.value=marketForSymbol(info.symbol);});
