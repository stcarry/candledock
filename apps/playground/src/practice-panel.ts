import {closedBars,isCalendarResolution,type Bar,type Chart,type LineHandle,type PositionLineOptions,
  createPaperAccount,executePaperOrder,executePaperSizedOrder,riskExit,executePaperTarget,evaluateStrategy,runBacktest,
  type PaperAccount,type PaperFill,type StrategySpec,type Operand,type Rule,type BacktestResult,type OrderSizing} from '@funnest/charts';
import {defaultCode,isDefaultCode,runCodeStrategy,type PositionTarget} from './code-strategy';
import type {Snapshot} from './datafeeds/yahoo';
import type {MarketDatafeed} from './market-datafeed';
import {futuresFillLabel,mountFuturesPractice,type FuturesStrategy} from './futures-practice';
import type {TradeReview} from './trade-review';
import {createT,intlLocale} from './i18n';
const t=createT({
 ko:{
  titlePaper:'가상매매',titleBacktest:'백테스트',liveStopped:'자동 연습 정지',liveRunning:'자동 연습 중 · {symbol} · {min}분 남음',
  close:'닫기',closePanelAria:'패널 닫기',closeAria:'{title} 닫기',
  capital:'초기 자본',allocation:'진입 비중 (%)',fee:'수수료 (bp)',slippage:'슬리피지 (bp)',allowShort:'숏 허용 (최대 1배)',
  sizeMode:'전략 진입 방식',sizeAllocation:'자산 비중 (%)',sizeQuantity:'고정 수량',sizeAmount:'고정 금액 (종목 통화)',entryQuantity:'진입 수량',entryAmount:'진입 금액 (수수료 별도)',
  strategy:'전략',stratMacdRisk:'MACD + 손익제한',stratRules:'조건 조합',stratCode:'JavaScript 코드',
  fastEma:'빠른 EMA',slowEma:'느린 EMA',signal:'시그널',takeProfitPct:'익절률 (%)',stopLossPct:'손절률 (%)',
  riskNote:'평균 체결가 대비, 비용 전 기준. 백테스트는 고가·저가로 판단하며 둘 다 닿으면 손절 우선, 갭은 시가에 청산합니다. 청산 후 새 MACD 교차까지 기다립니다.',
  entryRule:'매수 조건',exitRule:'청산 조건',leftOperand:'왼쪽 지표',rightOperand:'오른쪽 지표',periodValue:'기간/값',condition:'조건',
  opClose:'종가',opConstant:'상수',crossAbove:'상향 돌파',crossBelow:'하향 돌파',gt:'보다 큼',lt:'보다 작음',
  codeBody:'onBar(ctx) 함수 본문',
  codeNote:'ctx.bar / ctx.history / ctx.state(봉 사이 기억), ctx.position(이전 목표 -1/0/1), ctx.sma(기간, 이전봉수), ema, rsi, close, crossAbove, crossBelow. 반환: long / short / flat / hold. 현재 봉까지 접근하며 5초를 넘으면 중단합니다.',
  backtestStart:'백테스트 시작',backtestEnd:'백테스트 종료',runBacktest:'백테스트 실행',fillsCsv:'체결 CSV',backtestWindow:'백테스트 전용 창',
  autoDuration:'자동 연습 시간 (분)',autoStart:'새 자동 연습 시작',autoStop:'자동 연습 중지',
  orderMode:'수동 주문 방식',orderQuantity:'수량',orderAmount:'금액 (종목 통화)',manualQuantity:'수동 주문 수량',manualAmount:'수동 주문 금액 (수수료 별도)',
  paperBuy:'가상 매수',paperSell:'가상 매도',closeAll:'전량 청산',resetAccount:'연습 계좌 초기화',
  legacyNote:'금액 주문은 해당 종목 통화의 체결 금액이며 수수료는 별도입니다. 전략 수량/금액은 진입 기준, 청산은 전량입니다. 현재 종목의 독립 가상 계좌 · 실제 주문 없음 · 신호 확정 후 다음 봉 시가 체결 · 수동 주문은 최신 조회 가격 · 1bp=0.01% · 소수 수량 허용 · 레버리지·펀딩비·차입비 미포함. 자동 연습 종료 시 열린 포지션은 유지됩니다.',
  noResult:'백테스트를 실행하면 결과와 체결 내역이 표시됩니다.',equityAria:'백테스트 자산 곡선',
  thTime:'체결 시간',thSide:'매매',thPrice:'가격',thQuantity:'수량',thAmount:'거래 금액',thFee:'수수료',thReason:'사유',
  mEquity:'자산',mNetPnl:'순손익',mReturn:'수익률 (%)',mCash:'현금',mRealized:'실현손익',mUnrealized:'미실현손익',mFees:'총 수수료',mMaxDd:'최대 낙폭 (종가, %)',mClosedTrades:'종료 거래',mWinRate:'승률 (%)',
  buy:'매수',sell:'매도',
  rTakeProfit:'익절',rStopLoss:'손절',rEntry:'진입',rExit:'청산',rManual:'수동',rReversalClose:'전환 청산',rReversalOpen:'전환 진입',
  reviewBacktest:'백테스트',reviewPaper:'가상매매',lineBacktest:'백테스트 평균단가',linePaper:'가상 평균단가',
  contextBasis:'{symbol} · {resolution} · {currency} 기준',
  rangeInfo:'조회 범위: {from} ~ {to} ({count}봉). 입력 시간은 내 컴퓨터 시간대입니다.',
  loadQuoteFirst:'새 시세를 불러온 뒤 실행해주세요.',invalidRange:'유효한 시작·종료 시간을 입력해주세요.',backtestRunning:'백테스트 계산 중…',
  backtestDone:'백테스트 완료 · {fills}건 체결 · 데이터 {bars}봉 (미확정 봉 제외)',backtestRejected:' · 주문 거절 {count}건: {reason}',
  loadQuoteToStart:'시세를 불러온 뒤 시작해주세요.',endReplayFirst:'과거 재생을 종료한 뒤 자동 연습을 시작해주세요.',noRecentQuoteStart:'최근 시세가 없습니다. 시세를 새로고침한 뒤 시작해주세요.',
  durationRange:'자동 연습 시간은1~10,080분입니다.',started:'새 가상 계좌로 시작했습니다. 시작 후 새로 확정되는 신호부터 다음 봉 시가에 가상 체결합니다.',
  stopAutoFirst:'수동 주문 전 자동 연습을 중지해주세요.',noReplayOrder:'과거 재생 중에는 실시간 가상 주문을 할 수 없습니다.',noRecentQuoteOrder:'최근 시세가 없습니다. 시세 새로고침 후 주문해주세요.',
  noQuantity:'주문할 수량이 없습니다.',orderFilled:'가상 주문을 체결했습니다.',accountReset:'연습 계좌를 초기화했습니다.',csvSaved:'CSV를 저장했습니다.',saveCancelled:'저장을 취소했습니다.',
  stopDefault:'자동 연습을 중지했습니다.',stopSymbolChange:'종목·주기 변경으로 자동 연습을 중지했습니다.',stopReplay:'과거 재생으로 자동 연습을 중지했습니다.',
  stopStale:'시세가 5분 이상 끊겨 자동 연습을 중지했습니다. 다시 시작해주세요.',stopTimeUp:'설정한 연습 시간이 끝났습니다. 열린 포지션은 유지됩니다.',stopTimeUpShort:'설정한 연습 시간이 끝났습니다.',
  stopMaxBars:'10,000봉에 도달해 자동 연습을 중지했습니다. 새 연습을 시작해주세요.',stopError:'자동 연습 중지: {error}',
 },
 en:{
  titlePaper:'Paper trading',titleBacktest:'Backtest',liveStopped:'Auto practice stopped',liveRunning:'Practicing (auto) · {symbol} · {min} min left',
  close:'Close',closePanelAria:'Close panel',closeAria:'Close {title}',
  capital:'Initial capital',allocation:'Entry size (%)',fee:'Fee (bp)',slippage:'Slippage (bp)',allowShort:'Allow short (max 1x)',
  sizeMode:'Strategy entry sizing',sizeAllocation:'% of equity',sizeQuantity:'Fixed qty',sizeAmount:'Fixed amount (symbol currency)',entryQuantity:'Entry qty',entryAmount:'Entry amount (excl. fee)',
  strategy:'Strategy',stratMacdRisk:'MACD + take profit/stop loss',stratRules:'Rule combination',stratCode:'JavaScript code',
  fastEma:'Fast EMA',slowEma:'Slow EMA',signal:'Signal',takeProfitPct:'Take profit (%)',stopLossPct:'Stop loss (%)',
  riskNote:'Measured from the average fill price, before costs. Backtests use the high and low; if both are hit, the stop loss takes priority, and gaps close at the open. After closing, it waits for a new MACD crossover.',
  entryRule:'Buy condition',exitRule:'Close condition',leftOperand:'Left indicator',rightOperand:'Right indicator',periodValue:'Period/value',condition:'Condition',
  opClose:'Close',opConstant:'Constant',crossAbove:'Crosses above',crossBelow:'Crosses below',gt:'Greater than',lt:'Less than',
  codeBody:'onBar(ctx) function body',
  codeNote:'ctx.bar / ctx.history / ctx.state (persists between bars), ctx.position (previous target -1/0/1), ctx.sma(period, barsBack), ema, rsi, close, crossAbove, crossBelow. Return: long / short / flat / hold. Only bars up to the current one are accessible; execution stops after 5 seconds.',
  backtestStart:'Backtest start',backtestEnd:'Backtest end',runBacktest:'Run backtest',fillsCsv:'Fills CSV',backtestWindow:'Backtest window',
  autoDuration:'Auto practice duration (min)',autoStart:'Start new auto practice',autoStop:'Stop auto practice',
  orderMode:'Manual order type',orderQuantity:'Qty',orderAmount:'Amount (symbol currency)',manualQuantity:'Manual order qty',manualAmount:'Manual order amount (excl. fee)',
  paperBuy:'Paper buy',paperSell:'Paper sell',closeAll:'Close all',resetAccount:'Reset practice account',
  legacyNote:'Amount orders are fill amounts in the symbol currency, excluding fees. Strategy qty/amount applies to entries; closes are always the full position. Separate paper account per symbol · no real orders · signals fill at the next bar open once confirmed · manual orders use the latest fetched price · 1bp=0.01% · fractional quantities allowed · leverage, funding and borrow costs not included. Open positions are kept when auto practice ends.',
  noResult:'Run a backtest to see the results and fills.',equityAria:'Backtest equity curve',
  thTime:'Fill time',thSide:'Side',thPrice:'Price',thQuantity:'Qty',thAmount:'Amount',thFee:'Fee',thReason:'Reason',
  mEquity:'Equity',mNetPnl:'Net P&L',mReturn:'Return (%)',mCash:'Cash',mRealized:'Realized P&L',mUnrealized:'Unrealized P&L',mFees:'Total fees',mMaxDd:'Max drawdown (close, %)',mClosedTrades:'Closed trades',mWinRate:'Win rate (%)',
  buy:'Buy',sell:'Sell',
  rTakeProfit:'Take profit',rStopLoss:'Stop loss',rEntry:'Entry',rExit:'Close',rManual:'Manual',rReversalClose:'Reversal close',rReversalOpen:'Reversal entry',
  reviewBacktest:'Backtest',reviewPaper:'Paper trading',lineBacktest:'Backtest avg. price',linePaper:'Paper avg. price',
  contextBasis:'{symbol} · {resolution} · in {currency}',
  rangeInfo:'Loaded range: {from} ~ {to} ({count} bars). Times you enter use your computer time zone.',
  loadQuoteFirst:'Load fresh quotes, then run again.',invalidRange:'Enter a valid start and end time.',backtestRunning:'Running backtest…',
  backtestDone:'Backtest complete · {fills} fills · {bars} bars of data (excluding unconfirmed bar)',backtestRejected:' · {count} orders rejected: {reason}',
  loadQuoteToStart:'Load quotes before starting.',endReplayFirst:'End the replay before starting auto practice.',noRecentQuoteStart:'No recent quotes. Refresh quotes, then start.',
  durationRange:'Auto practice duration must be 1–10,080 minutes.',started:"Started with a new paper account. Signals confirmed after the start are filled virtually at the next bar's open.",
  stopAutoFirst:'Stop auto practice before placing manual orders.',noReplayOrder:'Live paper orders are not available during replay.',noRecentQuoteOrder:'No recent quotes. Refresh quotes, then place the order.',
  noQuantity:'No quantity to order.',orderFilled:'Paper order filled.',accountReset:'Practice account reset.',csvSaved:'CSV saved.',saveCancelled:'Save cancelled.',
  stopDefault:'Auto practice stopped.',stopSymbolChange:'Auto practice stopped because the symbol or timeframe changed.',stopReplay:'Auto practice stopped because replay started.',
  stopStale:'Auto practice stopped because quotes were down for over 5 minutes. Please start again.',stopTimeUp:'The practice time you set has ended. Open positions are kept.',stopTimeUpShort:'The practice time you set has ended.',
  stopMaxBars:'Auto practice stopped after reaching 10,000 bars. Please start a new practice.',stopError:'Auto practice stopped: {error}',
 },
});
const savedCode=()=>{const stored=localStorage.getItem('practice-code');return stored===null||isDefaultCode(stored)?defaultCode():stored;};
const localTime=(time:number)=>new Date(time-new Date(time).getTimezoneOffset()*60_000).toISOString().slice(0,16);
const number=(n:number)=>n.toLocaleString(intlLocale(),{maximumFractionDigits:4});
const operands=()=>`<option value="close">${t('opClose')}</option><option value="sma">SMA</option><option value="ema">EMA</option><option value="rsi">RSI</option><option value="constant">${t('opConstant')}</option>`;
function ruleRow(prefix:string,title:string){return `<fieldset class="practice-rule"><legend>${title}</legend><label>${t('leftOperand')}<select id="${prefix}-left">${operands()}</select></label><label>${t('periodValue')}<input id="${prefix}-left-value" type="number" value="5" step="any" /></label><label>${t('condition')}<select id="${prefix}-op"><option value="crossAbove">${t('crossAbove')}</option><option value="crossBelow">${t('crossBelow')}</option><option value="gt">${t('gt')}</option><option value="lt">${t('lt')}</option></select></label><label>${t('rightOperand')}<select id="${prefix}-right">${operands()}</select></label><label>${t('periodValue')}<input id="${prefix}-right-value" type="number" value="20" step="any" /></label></fieldset>`;}
type PracticeMode='paper'|'backtest';
interface PracticeState {resultResolution?:string;account:PaperAccount;fills:PaperFill[];result?:BacktestResult}
interface LiveRun {symbol:string;resolution:string;endAt:number;strategy:StrategySpec;source:string|null;feeBps:number;slippageBps:number;allocationPct:number;sizing:OrderSizing;allowShort:boolean;lastSignalTime:number;lastSnapshotAt:number;pending:{time:number;target:PositionTarget}[];generation:number;history:Bar[];startedAt:number;frozenTime:number;controller:AbortController|null;startSession?:{start:number;end:number}}
interface PracticeWindowOptions {standalone:boolean;openWindow:()=>void;inlineTest:boolean}
export function mountPracticePanel(chart:Chart,review:TradeReview,feed:MarketDatafeed,
 {standalone,openWindow,inlineTest}:PracticeWindowOptions){
 const tradingEnabled=standalone||inlineTest;
 const panel=document.createElement('section');panel.id='practice-panel';panel.className='practice-panel';panel.hidden=true;panel.setAttribute('aria-labelledby','practice-heading');panel.dataset.mode='paper';
 panel.innerHTML=`<header><strong id="practice-heading" tabindex="-1">${t('titlePaper')}</strong><span id="practice-context"></span><span id="practice-live-state" data-paper-only role="status">${t('liveStopped')}</span><button type="button" id="practice-close" aria-label="${t('closePanelAria')}">${t('close')}</button></header>
 <div class="practice-body"><div class="practice-setup">
 <div id="practice-general-settings" class="practice-settings"><label>${t('capital')}<input id="practice-capital" type="number" min="1" value="10000" /></label><label>${t('allocation')}<input id="practice-allocation" type="number" min="1" max="100" value="100" /></label><label>${t('fee')}<input id="practice-fee" type="number" min="0" max="1000" step="0.1" value="10" /></label><label>${t('slippage')}<input id="practice-slippage" type="number" min="0" max="1000" step="0.1" value="0" /></label><label class="practice-check"><input id="practice-short" type="checkbox" /> ${t('allowShort')}</label></div>
 <div id="practice-general-sizing" class="practice-settings"><label>${t('sizeMode')}<select id="practice-size-mode"><option value="allocation">${t('sizeAllocation')}</option><option value="quantity">${t('sizeQuantity')}</option><option value="amount">${t('sizeAmount')}</option></select></label><label id="practice-size-quantity-wrap" hidden>${t('entryQuantity')}<input id="practice-size-quantity" type="number" min="0.00000001" step="any" value="0.01" /></label><label id="practice-size-amount-wrap" hidden>${t('entryAmount')}<input id="practice-size-amount" type="number" min="0.00000001" step="any" value="10" /></label></div>
 <label>${t('strategy')}<select id="practice-strategy"><option value="macd">MACD Strategy</option><option value="macd-risk">${t('stratMacdRisk')}</option><option value="rules">${t('stratRules')}</option><option value="code">${t('stratCode')}</option></select></label>
 <div id="practice-macd" class="practice-settings"><label>${t('fastEma')}<input id="practice-fast" type="number" min="1" value="12" /></label><label>${t('slowEma')}<input id="practice-slow" type="number" min="1" value="26" /></label><label>${t('signal')}<input id="practice-signal" type="number" min="1" value="9" /></label></div>
 <div id="practice-risk" hidden><div class="practice-settings"><label>${t('takeProfitPct')}<input id="practice-profit" type="number" value="5" min="0.01" max="99.99" step="0.1" /></label><label>${t('stopLossPct')}<input id="practice-loss" type="number" value="-5" min="-99.99" max="-0.01" step="0.1" /></label></div><p class="practice-note">${t('riskNote')}</p></div>
 <div id="practice-rules" hidden>${ruleRow('entry',t('entryRule'))}${ruleRow('exit',t('exitRule'))}</div>
 <div id="practice-code-wrap" hidden><label>${t('codeBody')}<textarea id="practice-code" rows="7" spellcheck="false"></textarea></label><p class="practice-note">${t('codeNote')}</p></div>
 <div data-paper-only id="practice-futures-slot"></div>
 <div data-backtest-only class="practice-settings"><label>${t('backtestStart')}<input id="practice-from" type="datetime-local" /></label><label>${t('backtestEnd')}<input id="practice-to" type="datetime-local" /></label></div>
 <p data-backtest-only class="practice-note" id="practice-range"></p>
 <div class="practice-actions" id="practice-actions"><button data-backtest-only id="practice-backtest" type="button">${t('runBacktest')}</button><button id="practice-export" type="button">${t('fillsCsv')}</button><button data-backtest-only id="full-backtest" type="button">${t('backtestWindow')}</button></div>
 <div data-paper-only id="practice-legacy-auto" class="practice-settings"><label>${t('autoDuration')}<input id="practice-duration" type="number" value="60" min="1" max="10080" /></label><button id="practice-start" type="button">${t('autoStart')}</button><button id="practice-stop" type="button">${t('autoStop')}</button></div>
 <div data-paper-only id="practice-legacy-manual" class="practice-settings"><label>${t('orderMode')}<select id="practice-order-mode"><option value="quantity">${t('orderQuantity')}</option><option value="amount">${t('orderAmount')}</option></select></label><label id="practice-quantity-wrap">${t('manualQuantity')}<input id="practice-quantity" type="number" value="1" min="0.00000001" step="any" /></label><label id="practice-amount-wrap" hidden>${t('manualAmount')}<input id="practice-amount" type="number" value="10" min="0.00000001" step="any" /></label><button id="practice-buy" type="button">${t('paperBuy')}</button><button id="practice-sell" type="button">${t('paperSell')}</button><button id="practice-flat" type="button">${t('closeAll')}</button><button id="practice-reset" type="button">${t('resetAccount')}</button></div>
 <p data-paper-only id="practice-legacy-note" class="practice-note">${t('legacyNote')}</p>
 </div><div class="practice-output"><p id="practice-message" role="status"></p><p id="practice-no-result" class="practice-note" hidden>${t('noResult')}</p><div class="practice-results"><div id="practice-metrics"></div><canvas data-backtest-only id="practice-equity" width="600" height="100" aria-label="${t('equityAria')}"></canvas><div class="practice-table-wrap"><table><thead><tr><th>${t('thTime')}</th><th>${t('thSide')}</th><th>${t('thPrice')}</th><th>${t('thQuantity')}</th><th>${t('thAmount')}</th><th>${t('thFee')}</th><th>${t('thReason')}</th></tr></thead><tbody id="practice-trades"></tbody></table></div></div></div></div>`;
 document.getElementById('chart')!.after(panel);
 if(standalone){
   const setup=panel.querySelector('.practice-setup')!;
   setup.prepend(panel.querySelector('header')!,panel.querySelector('#practice-futures-slot')!);
 }
 const el=<T extends HTMLElement>(id:string)=>panel.querySelector<T>(`#${id}`)!;
 const input=(id:string)=>el<HTMLInputElement>(`practice-${id}`);
 const val=(id:string)=>Number(input(id).value);
 const states=new Map<string,PracticeState>();let latest:Snapshot|null=null,live:LiveRun|null=null,backtestAbort:AbortController|null=null,backtestGeneration=0,lastDateContext='';
 let positionLine:LineHandle<PositionLineOptions>|null=null;
 let mode:PracticeMode='paper';
 const messages:Record<PracticeMode,string>={paper:'',backtest:''};
 const resultsElement=panel.querySelector<HTMLElement>('.practice-results')!;
 const toggles={paper:document.getElementById('practice-toggle')!,backtest:document.getElementById('backtest-toggle')!};
 const modeTitle=(m:PracticeMode)=>t(m==='paper'?'titlePaper':'titleBacktest');
 const current=()=>{
   const symbol=chart.symbolInfo?.symbol??'AAPL';let state=states.get(symbol);
   if(!state){let restored:PracticeState|null=null;try{const raw=localStorage.getItem(`practice-account:${symbol}`);if(raw){const s=JSON.parse(raw);if(Number.isFinite(s.account?.cash)&&Array.isArray(s.fills))restored=s;}}catch{}
     const storedCapital=Number(localStorage.getItem(`practice-initial-capital:${symbol}`));const initialCapital=storedCapital>0?storedCapital:chart.symbolInfo?.country==='KR'?10000000:10000;
     state=restored??{account:createPaperAccount(initialCapital),fills:[]};states.set(symbol,state);}
   return state;
 };
 const persist=()=>{if(chart.symbolInfo){const state=current();localStorage.setItem(`practice-account:${chart.symbolInfo.symbol}`,JSON.stringify({account:state.account,fills:state.fills}));}};
 const message=(text:string,scope=mode)=>{
   messages[scope]=text;
   if(scope===mode)el('practice-message').textContent=text;
 };
 const selected=()=>el<HTMLSelectElement>('practice-strategy').value;
 const isPerp=()=>chart.symbolInfo?.symbol.startsWith('BINANCE-PERP:')??false;
 const readFuturesStrategy=():FuturesStrategy=>{
   return {spec:strategy(),...(selected()==='code'?{code:el<HTMLTextAreaElement>('practice-code').value}:{})};
 };
 const futures=mountFuturesPractice(el('practice-futures-slot'),chart,feed,review,readFuturesStrategy,
   ()=>mode==='paper',tradingEnabled,standalone?panel.querySelector<HTMLElement>('.practice-output')!:null);

 function operand(prefix:string):Operand{const kind=el<HTMLSelectElement>(prefix).value,value=Number(el<HTMLInputElement>(`${prefix}-value`).value);return kind==='close'?{kind:'close'}:kind==='constant'?{kind:'constant',value}:{kind:kind as 'sma'|'ema'|'rsi',period:value};}
 function rule(prefix:string):Rule{return {left:operand(`${prefix}-left`),op:el<HTMLSelectElement>(`${prefix}-op`).value as Rule['op'],right:operand(`${prefix}-right`)};}
 function strategy():StrategySpec{
   if(selected()==='macd-risk')return {kind:'macd-risk',fast:val('fast'),slow:val('slow'),signal:val('signal'),takeProfitPct:val('profit'),stopLossPct:-val('loss')};return selected()==='rules'?{kind:'rules',entry:rule('entry'),exit:rule('exit')}:{kind:'macd',fast:val('fast'),slow:val('slow'),signal:val('signal')};}
 function sizing():OrderSizing{const mode=el<HTMLSelectElement>('practice-size-mode').value as OrderSizing['mode'];return {mode,value:mode==='allocation'?val('allocation'):val(`size-${mode}`)};}
 function options(){const size=sizing(),spec=strategy();return {sizing:size,initialCapital:val('capital'),allocationPct:size.mode==='allocation'?size.value:100,feeBps:val('fee'),slippageBps:val('slippage'),allowShort:input('short').checked,strategy:spec};}
 function cancelBacktest(){backtestGeneration++;backtestAbort?.abort();backtestAbort=null;el('practice-backtest').removeAttribute('disabled');}
 function stop(reason=t('stopDefault')) {live?.controller?.abort();live=null;updateLive();if(reason)message(reason,'paper');}
 function updateLive(){el('practice-live-state').textContent=live?t('liveRunning',{symbol:live.symbol,min:Math.max(0,Math.ceil((live.endAt-Date.now())/60000))}):t('liveStopped');el('practice-start').toggleAttribute('disabled',!!live);}
 function render(){
   const state=current(),backtest=mode==='backtest';
   const result=backtest&&state.resultResolution===chart.currentResolution?state.result:undefined;
   const mark=(latest&&latest.symbol===chart.symbolInfo?.symbol?latest.bars.at(-1)?.close:chart.bars.at(-1)?.close)??0;
   const perp=isPerp();
   el('practice-legacy-auto').hidden=perp;el('practice-legacy-manual').hidden=perp;el('practice-legacy-note').hidden=perp;
   resultsElement.hidden=backtest?!result:perp;
   el('practice-no-result').hidden=!backtest||!!result;
   if(resultsElement.hidden){
     positionLine?.remove();positionLine=null;
     futures.render(perp&&!backtest);return;
   }
   futures.render();
   if(backtest)futures.hideLine();
   const account=state.account,equity=result?.equity??account.cash+account.position.quantity*mark;
   const pnl=result?.netPnl??equity-account.initialCapital;
   const allEntries=[['mEquity',equity],['mNetPnl',pnl],['mReturn',result?.returnPct??pnl/account.initialCapital*100],['mCash',result?.cash??account.cash],['mRealized',result?.realizedPnl??account.realizedPnl],['mUnrealized',result?.unrealizedPnl??(mark-account.position.averagePrice)*account.position.quantity],['mFees',result?.feesPaid??account.feesPaid],['mMaxDd',result?.maxDrawdownPct??0],['mClosedTrades',result?.closedTrades??account.closedTrades],['mWinRate',result?.winRate??(account.closedTrades?account.winningTrades/account.closedTrades*100:0)]] as const;
   const entries=backtest?allEntries:allEntries.filter(([key])=>key!=='mMaxDd');
   const metrics=el('practice-metrics');metrics.replaceChildren();
   for(const [key,value] of entries){const box=document.createElement('div'),label=document.createElement('span'),amount=document.createElement('b');label.textContent=t(key);amount.textContent=number(value);box.append(label,amount);metrics.append(box);}
   const fills=result?.fills??state.fills,body=el('practice-trades');body.replaceChildren();
   for(const fill of fills.slice(-150).reverse()){const row=document.createElement('tr');for(const text of [new Date(fill.time).toLocaleString(intlLocale()),fill.side==='buy'?t('buy'):t('sell'),number(fill.price),number(fill.quantity),number(fill.price*fill.quantity),number(fill.fee),({'take-profit':t('rTakeProfit'),'stop-loss':t('rStopLoss'),entry:t('rEntry'),exit:t('rExit'),manual:t('rManual'),'reversal-close':t('rReversalClose'),'reversal-open':t('rReversalOpen')} as Record<string,string>)[fill.reason]??futuresFillLabel(fill.reason)]){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}body.append(row);}
   review.setInternalTrades(fills,result?t('reviewBacktest'):t('reviewPaper'));
   positionLine?.remove();positionLine=null;const position=result?.position??account.position;
   if(position.quantity)positionLine=chart.addPositionLine({price:position.averagePrice,quantity:Math.abs(position.quantity),side:position.quantity>0?'long':'short',label:result?t('lineBacktest'):t('linePaper'),pnlPrecision:2});
   const canvas=el<HTMLCanvasElement>('practice-equity'),ctx=canvas.getContext('2d')!;ctx.clearRect(0,0,canvas.width,canvas.height);
   const curve=result?.equityCurve??[];
   if(curve.length>1){let lo=Infinity,hi=-Infinity;for(const point of curve){lo=Math.min(lo,point.equity);hi=Math.max(hi,point.equity);}ctx.strokeStyle='#3182f6';ctx.lineWidth=2;ctx.beginPath();curve.forEach((p,i)=>{const x=i/(curve.length-1)*(canvas.width-12)+6,y=canvas.height-6-(p.equity-lo)/(hi-lo||1)*(canvas.height-12);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.stroke();}
 }
 let defaultRange: {from:string;to:string} | undefined;
 function useDefaultRange(s:Snapshot){
   const last=s.bars.at(-1)?.time??Date.now();
   const earliest=s.bars[0]?.time??last;
   const first=isCalendarResolution(s.resolution)?s.bars.at(-90)?.time??earliest:Math.max(earliest,last-90*86_400_000);
   defaultRange={from:localTime(first),to:localTime(last)};
   input('from').value=defaultRange.from;input('to').value=defaultRange.to;
 }
 function strategyFields(){
   if(latest&&defaultRange&&input('from').value===defaultRange.from&&input('to').value===defaultRange.to) useDefaultRange(latest);
   el('practice-general-settings').hidden=mode==='paper'&&isPerp();
   el('practice-general-sizing').hidden=el('practice-general-settings').hidden;updateLive();futures.render();
el('practice-macd').hidden=!['macd','macd-risk'].includes(selected());el('practice-risk').hidden=selected()!=='macd-risk';el('practice-rules').hidden=selected()!=='rules';el('practice-code-wrap').hidden=selected()!=='code';}
 el<HTMLSelectElement>('practice-strategy').onchange=strategyFields;
 el<HTMLTextAreaElement>('practice-code').value=savedCode();
 el<HTMLTextAreaElement>('practice-code').onchange=()=>localStorage.setItem('practice-code',el<HTMLTextAreaElement>('practice-code').value);
 for(const prefix of ['entry','exit']){el<HTMLSelectElement>(`${prefix}-left`).value='sma';el<HTMLSelectElement>(`${prefix}-right`).value='sma';}el<HTMLSelectElement>('exit-op').value='crossBelow';
 try{const config=JSON.parse(localStorage.getItem('practice-settings-v1')??'{}');for(const field of panel.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select')){if(!field.id.startsWith('futures-')&&field.id in config&&!['practice-capital','practice-from','practice-to'].includes(field.id)){if(field instanceof HTMLInputElement&&field.type==='checkbox')field.checked=config[field.id]===true;else field.value=String(config[field.id]);}}
 }catch{}
 if(!selected())el<HTMLSelectElement>('practice-strategy').value='macd';
 function sizeFields(){const mode=el<HTMLSelectElement>('practice-size-mode').value;el('practice-size-quantity-wrap').hidden=mode!=='quantity';el('practice-size-amount-wrap').hidden=mode!=='amount';input('allocation').parentElement!.hidden=mode!=='allocation';const manual=el<HTMLSelectElement>('practice-order-mode').value;el('practice-quantity-wrap').hidden=manual!=='quantity';el('practice-amount-wrap').hidden=manual!=='amount';}
 el<HTMLSelectElement>('practice-size-mode').onchange=sizeFields;el<HTMLSelectElement>('practice-order-mode').onchange=sizeFields;sizeFields();
 strategyFields();
 panel.addEventListener('change',()=>{const config:Record<string,string|boolean>={};for(const field of panel.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select'))if(!field.id.startsWith('futures-')&&!['practice-capital','practice-from','practice-to'].includes(field.id))config[field.id]=field instanceof HTMLInputElement&&field.type==='checkbox'?field.checked:field.value;localStorage.setItem('practice-settings-v1',JSON.stringify(config));if(chart.symbolInfo&&val('capital')>0)localStorage.setItem(`practice-initial-capital:${chart.symbolInfo.symbol}`,String(val('capital')));});
 function syncToggles(){
   for(const [key,toggle] of Object.entries(toggles))toggle.setAttribute('aria-expanded',String(!panel.hidden&&key===mode));
 }
 const panelVisibility=new MutationObserver(syncToggles);
 panelVisibility.observe(panel,{attributes:true,attributeFilter:['hidden']});
 function openPanel(next:PracticeMode){
   if(!panel.hidden&&mode===next){panel.hidden=true;syncToggles();return;}
   mode=next;panel.dataset.mode=mode;panel.hidden=false;
   el('practice-heading').textContent=modeTitle(mode);
   el('practice-close').setAttribute('aria-label',t('closeAria',{title:modeTitle(mode)}));
   el('practice-message').textContent=messages[mode];
   const reviewPanel=document.getElementById('trade-review-panel');
   if(reviewPanel)reviewPanel.hidden=true;
   review.showInternal();
   strategyFields();render();syncToggles();
   el('practice-heading').focus({preventScroll:true});
 }
 el('practice-close').onclick=()=>{panel.hidden=true;syncToggles();toggles[mode].focus();};
 toggles.paper.onclick=tradingEnabled?()=>openPanel('paper'):openWindow;
 toggles.backtest.onclick=()=>openPanel('backtest');
 el('practice-backtest').onclick=async()=>{
   const say=(text:string)=>message(text,'backtest');
   const snapshot=latest;if(!snapshot){say(t('loadQuoteFirst'));return;}
   const context=`${snapshot.symbol}|${snapshot.resolution}`;
   const from=new Date(input('from').value).getTime(),to=new Date(input('to').value).getTime();
   if(!Number.isFinite(from)||!Number.isFinite(to)||from>to){say(t('invalidRange'));return;}
   const bars=closedBars(snapshot.bars,snapshot.resolution,snapshot.requestedAt,snapshot.session,snapshot.timezone);
   const generation=++backtestGeneration;
   const source=selected()==='code'?el<HTMLTextAreaElement>('practice-code').value:null;
   el('practice-backtest').setAttribute('disabled','');say(t('backtestRunning'));const controller=new AbortController();backtestAbort=controller;
   try{
     const config=options();
     const targets=source!==null?await runCodeStrategy(source,bars,controller.signal):undefined;
     if(generation!==backtestGeneration||`${chart.symbolInfo?.symbol}|${chart.currentResolution}`!==context)return;
     const result=runBacktest(bars,{...config,from,to,...(targets?{targets}:{})});
     const state=current();state.result=result;state.resultResolution=snapshot.resolution;if(mode==='backtest'&&!panel.hidden){review.showInternal();render();}say(t('backtestDone',{fills:result.fills.length,bars:bars.length.toLocaleString(intlLocale())})+(result.rejectedOrders.length?t('backtestRejected',{count:result.rejectedOrders.length,reason:String(result.rejectedOrders[0]!.reason)}):''));
   }catch(error){if(generation===backtestGeneration)say(String(error));}finally{if(generation===backtestGeneration){el('practice-backtest').removeAttribute('disabled');if(backtestAbort===controller)backtestAbort=null;}}
 };
 el('practice-start').onclick=()=>{
   if(!tradingEnabled)return;
   const s=latest;if(!s){message(t('loadQuoteToStart'));return;}
   if(chart.replay.active){message(t('endReplayFirst'));return;}
   if(Date.now()-s.requestedAt>180000){message(t('noRecentQuoteStart'));return;}
   try{const config=options(),duration=val('duration');if(!(duration>=1&&duration<=10080))throw Error(t('durationRange'));
     // Validate settings before replacing the practice account.
     runBacktest(s.bars,{...config,from:s.requestedAt,to:s.requestedAt});
     const startedAt=Date.now(),confirmed=closedBars(s.bars,s.resolution,startedAt,s.session,s.timezone);current().account=createPaperAccount(config.initialCapital);current().fills=[];
     live={...config,symbol:s.symbol,resolution:s.resolution,endAt:Date.now()+duration*60_000,source:selected()==='code'?el<HTMLTextAreaElement>('practice-code').value:null,lastSignalTime:confirmed.at(-1)?.time??-Infinity,lastSnapshotAt:s.requestedAt,pending:[],generation:0,history:s.bars.map(b=>({...b})),startedAt,controller:null,frozenTime:closedBars(s.bars,s.resolution,s.requestedAt,s.session,s.timezone).at(-1)?.time??-Infinity,...(s.session?{startSession:s.session}:{})};
     review.showInternal();updateLive();render();persist();message(t('started'));
   }catch(error){message(String(error));}
 };
 el('practice-stop').onclick=()=>stop();
 const manual=(side:'buy'|'sell',flatten=false)=>{
   if(!tradingEnabled)return;
   if(live){message(t('stopAutoFirst'));return;}
   if(chart.replay.active){message(t('noReplayOrder'));return;}
   if(!latest||Date.now()-latest.requestedAt>180_000){message(t('noRecentQuoteOrder'));return;}
   const state=current(),quantity=flatten?Math.abs(state.account.position.quantity):val('quantity'),actualSide=flatten?(state.account.position.quantity>0?'sell':'buy'):side;
   const mark=latest.bars.at(-1)?.close;if(!mark||flatten&&!quantity){message(t('noQuantity'));return;}
   const costs={feeBps:val('fee'),slippageBps:val('slippage'),allowShort:input('short').checked,reason:'manual'};const orderMode=el<HTMLSelectElement>('practice-order-mode').value as 'quantity'|'amount';
   const result=flatten?executePaperOrder(state.account,actualSide,quantity,mark,Date.now(),costs):executePaperSizedOrder(state.account,actualSide,{mode:orderMode,value:orderMode==='amount'?val('amount'):quantity},mark,Date.now(),costs);
   if(result.error){message(result.error);return;}state.account=result.account;if(result.fill)state.fills.push(result.fill);review.showInternal();persist();render();message(t('orderFilled'));
 };
 el('practice-buy').onclick=()=>manual('buy');el('practice-sell').onclick=()=>manual('sell');el('practice-flat').onclick=()=>manual('sell',true);
 el('practice-reset').onclick=()=>{if(!tradingEnabled)return;try{stop('');const state=current();state.account=createPaperAccount(val('capital'));state.fills=[];persist();render();message(t('accountReset'));}catch(error){message(String(error));}};
 el('practice-export').onclick=()=>{
   const state=current(),scope=mode;
   const fills=scope==='backtest'?(state.resultResolution===chart.currentResolution?state.result?.fills??[]:[]):isPerp()?futures.currentFills():state.fills;
   const rows=[['time','side','price','quantity','amount','fee','reason'],...fills.map(f=>[new Date(f.time).toISOString(),f.side,f.price,f.quantity,f.price*f.quantity,f.fee,f.reason])];
   const csv='\uFEFF'+rows.map(r=>r.map(v=>`"${String(v).replaceAll('"','""')}"`).join(',')).join('\n');
   if((window as Window & {__funnestDesktop?:boolean}).__funnestDesktop){
     const host=(window as any).webkit.messageHandlers.desktop;void host.postMessage({action:'saveFile',name:`${scope==='paper'?'practice':'backtest'}-${chart.symbolInfo?.symbol.replaceAll(':','-')??'trades'}.csv`,content:csv}).then((saved:boolean)=>message(saved?t('csvSaved'):t('saveCancelled'),scope)).catch((error:unknown)=>message(String(error),scope));return;
   }
   const a=document.createElement('a'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.href=url;a.download=`${scope==='paper'?'practice':'backtest'}-${chart.symbolInfo?.symbol.replaceAll(':','-')??'trades'}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 chart.on('loadingChange',loading=>{if(loading){stop(live?t('stopSymbolChange'):'');cancelBacktest();latest=null;}});
 chart.on('replayChange',status=>{if(status.active)stop(t('stopReplay'));});
 chart.on('symbolChange',()=>{
   positionLine?.remove();positionLine=null;el('practice-context').textContent=t('contextBasis',{symbol:chart.symbolInfo?.symbol??'undefined',resolution:String(chart.currentResolution),currency:chart.symbolInfo?.country==='KR'?'KRW':chart.symbolInfo?.type==='crypto'?(chart.symbolInfo.name.split('/')[1]?.trim().split(' ')[0]??'USD'):'USD'});
   const savedCapital=Number(localStorage.getItem(`practice-initial-capital:${chart.symbolInfo!.symbol}`));input('capital').value=String(savedCapital>0?savedCapital:current().account.initialCapital);strategyFields();render();
 });
 const interval=setInterval(()=>{if(live&&Date.now()-live.lastSnapshotAt>300_000)stop(t('stopStale'));if(live&&Date.now()>=live.endAt)stop(t('stopTimeUp'));updateLive();},1000);
 window.addEventListener('pagehide',()=>{clearInterval(interval);stop('');cancelBacktest();});
 async function onSnapshot(s:Snapshot){
   if(s.symbol!==chart.symbolInfo?.symbol||s.resolution!==chart.currentResolution)return;latest=s;
   if(lastDateContext!==`${s.symbol}|${s.resolution}`||!input('from').value||!input('to').value){useDefaultRange(s);lastDateContext=`${s.symbol}|${s.resolution}`;}
   el('practice-range').textContent=t('rangeInfo',{from:new Date(s.bars[0]?.time??s.requestedAt).toLocaleString(intlLocale()),to:new Date(s.bars.at(-1)?.time??s.requestedAt).toLocaleString(intlLocale()),count:s.bars.length.toLocaleString(intlLocale())});
   if(!live){if(!panel.hidden)render();return;}
   const run=live;if(s.requestedAt<=run.lastSnapshotAt)return;
   if(s.symbol!==run.symbol||s.resolution!==run.resolution){stop(t('stopSymbolChange'));return;}
   if(Date.now()>=run.endAt){stop(t('stopTimeUpShort'));return;}
   const history=new Map(run.history.map(b=>[b.time,b]));for(const b of s.bars)if(b.time>run.frozenTime||!history.has(b.time))history.set(b.time,{...b});
   run.history=[...history.values()].sort((a,b)=>a.time-b.time);
   if(run.history.length>10000){stop(t('stopMaxBars'));return;}
   if(s.requestedAt-run.lastSnapshotAt>300_000){stop(t('stopStale'));return;}
   run.lastSnapshotAt=s.requestedAt;const generation=++run.generation;run.controller?.abort();const controller=new AbortController();run.controller=controller;
   try{
     const targets=run.source!==null?await runCodeStrategy(run.source,run.history,controller.signal):evaluateStrategy(run.history,run.strategy);
     if(live!==run||generation!==run.generation)return;
     const confirmed=closedBars(run.history,s.resolution,s.requestedAt,s.session,s.timezone),closedTimes=new Set(confirmed.map(b=>b.time));
     for(let i=1;i<run.history.length;i++){const b=run.history[i]!;if(b.time>run.lastSignalTime&&closedTimes.has(b.time)&&!closedBars([b],s.resolution,run.startedAt,run.startSession,s.timezone).length&&targets[i]!==targets[i-1])run.pending.push({time:b.time,target:targets[i]!});}
     run.lastSignalTime=Math.max(run.lastSignalTime,confirmed.at(-1)?.time??-Infinity);run.frozenTime=Math.max(run.frozenTime,confirmed.at(-1)?.time??-Infinity);
     const state=current();
     for(const pending of [...run.pending]){const next=run.history.find(b=>b.time>pending.time);if(!next||next.time>s.requestedAt)continue;
       if(next.time<run.startedAt){run.pending=run.pending.filter(p=>p!==pending);continue;}
       const result=executePaperTarget(state.account,pending.target,next.open,next.time,{allocationPct:run.allocationPct,sizing:run.sizing,feeBps:run.feeBps,slippageBps:run.slippageBps,allowShort:run.allowShort,reason:'automatic'});
       state.account=result.account;state.fills.push(...result.fills);run.pending=run.pending.filter(p=>p!==pending);if(result.errors?.length)message(result.errors.join('; '),'paper');
     }
     const quote=s.bars.at(-1);if(quote){const point={...quote,open:quote.close,high:quote.close,low:quote.close};const exit=riskExit(state.account,point,run.strategy);if(exit){const closed=executePaperOrder(state.account,state.account.position.quantity>0?'sell':'buy',Math.abs(state.account.position.quantity),exit.price,s.requestedAt,{feeBps:run.feeBps,slippageBps:run.slippageBps,allowShort:run.allowShort,reason:exit.reason});state.account=closed.account;if(closed.fill)state.fills.push(closed.fill);if(closed.error)message(closed.error,'paper');}}
     persist();if(mode==='paper')render();
   }catch(error){if(live===run&&generation===run.generation)stop(t('stopError',{error:String(error)}));}finally{if(run.controller===controller)run.controller=null;}
 }
 if(standalone)openPanel('paper');
 return {onSnapshot,render,stop};
}
