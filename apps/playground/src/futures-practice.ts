import {closedBars,createFuturesAccount,defaultFuturesSettings,evaluateStrategy,resolutionToMs,
  futuresBreakEvenPrice,futuresLimitPrice,futuresLiquidationPrice,futuresMetrics,futuresOrder,futuresRisk,reduceFuturesLimit,reverseFuturesPosition,validateFuturesSettings,
  futuresPositionExitAtPrice,futuresPositionExitPrices,roundToTick,setFuturesPositionExits,type FuturesPositionExit,type FuturesPositionExitPatch,
  stepFuturesMinute,type Bar,type Chart,type FuturesAccount,type FuturesAction,type FuturesSettings,
  type LineHandle,type OrderLineOptions,type PaperFill,type PositionLineOptions,type StrategySpec} from '@funnest/charts';
import {createT,intlLocale} from './i18n';
import {runCodeStrategy} from './code-strategy';
import type {MarketDatafeed} from './market-datafeed';
import type {TradeReview} from './trade-review';

export type FuturesStrategy = {spec:StrategySpec;code?:string};
interface Run {strategy:FuturesStrategy;label:string;settings:FuturesSettings;resolution:string;firstOpen:number;ends:number;startedAt:number;controller:AbortController}
type LimitOrder={id:string;target:1|-1;price:number;placedAt:number}&(
  {settings:FuturesSettings;close?:undefined}|{close:{quantity:number;openedAt:number};settings?:undefined}
);
type ManualAction={target:1|-1}|{target:0;percent?:number;limitPrice?:number}|{reverse:true};
interface Book {orders:LimitOrder[];account:FuturesAccount;settings:FuturesSettings;fills:PaperFill[];tradePrice:number;markQuote?:{price:number;time:number};lastMinute:number;run:Run|null;message:string;exitMessage:string;busy:boolean}
const prefix='BINANCE-PERP:';
const minute=60_000;
const t=createT({
  ko:{
    exitTp:'익절 TP',
    exitSl:'손절 SL',
    tabPosition:'포지션',
    tabOpenOrders:'미체결 주문',
    tabHistory:'체결 내역',
    tabAssets:'자산',
    rLongEntry:'롱 진입',
    rShortEntry:'숏 진입',
    rLimitLongEntry:'지정가 롱 진입',
    rLimitShortEntry:'지정가 숏 진입',
    rReverseLong:'롱 전환 청산',
    rReverseShort:'숏 전환 청산',
    rExit:'전량 청산',
    rLimitExit:'지정가 청산',
    rPartialManual:'수동 분할청산',
    rPartialTp:'조건 분할청산',
    rTakeProfit:'익절',
    rStopLoss:'손절',
    rTrailingStop:'트레일링 스톱',
    rLiquidation:'모의 강제청산',
    nMargin:'주문 증거금',
    nLongLeverage:'롱 배수',
    nShortLeverage:'숏 배수',
    nFee:'수수료 (bp)',
    nSlippage:'슬리피지 (bp)',
    nStopLoss:'손절 (%)',
    nTakeProfit:'익절 (%)',
    nTrailing:'트레일링 거리 (%)',
    nTrailingActivation:'트레일링 활성 수익 (%)',
    nPartialTrigger:'분할청산 수익 (%)',
    nPartialClose:'자동 청산 비율 (%)',
    title:'선물 모의매매 · 격리 증거금',
    sectionAria:'선물 모의매매',
    startCash:'시작 예수금',
    resetAccount:'새 모의 계좌 만들기',
    direction:'허용 방향',
    dirBoth:'롱·숏',
    dirLong:'롱만',
    dirShort:'숏만',
    exitLegend:'포지션 자동 청산',
    exitNote:'평균 진입가 대비 가격 변화율입니다. 0은 해당 조건을 끕니다. 트레일링 활성 0은 진입 직후 활성화합니다. 수정한 청산 조건은 다음 포지션에 적용됩니다.',
    orderType:'주문 유형',
    typeMarket:'시장가',
    typeLimit:'지정가',
    limitPriceLabel:'지정가',
    enterLong:'롱 진입',
    enterShort:'숏 진입',
    manualCloseRatio:'수동 청산 비율 (%)',
    closeByRatio:'비율 청산',
    closeAll:'전량 청산',
    autoMinutes:'자동연습 (분)',
    autoStart:'전략 자동연습 시작',
    autoStop:'전략 자동연습 중지',
    autoNote:'위에서 고른 전략과 시작 시점의 설정으로 자동 진입합니다. 수동 주문은 자동연습을 중지한 뒤 사용합니다. 모의 유지증거금 0.5% · 펀딩비 미포함.',
    activityAria:'선물 거래 현황',
    noPosition:'열린 포지션 없음',
    positionTableAria:'포지션 정보 및 주문',
    thSymbol:'종목',
    thQtyNotional:'수량 / 명목가',
    thEntry:'진입가',
    thBreakEven:'손익분기',
    breakEvenTitle:'현재 포지션의 실현손익과 모의 체결비용을 반영한 가격',
    markPrice:'기준가',
    lastFillPrice:'최근 체결가',
    thLiq:'모의 청산가',
    thMarginRatio:'증거금률',
    thMargin:'증거금',
    thUnrealized:'미실현 손익 / ROE',
    thClose:'포지션 청산',
    thReverse:'방향 전환',
    thExits:'포지션 TP/SL',
    isolated:'격리',
    closeGroupAria:'포지션 청산 주문',
    closeTypeAria:'청산 주문 유형',
    closeLimitAria:'청산 지정가',
    pricePlaceholder:'가격',
    closeRatioAria:'청산 비율 (%)',
    btnClose:'청산',
    reverseTitle:'시장가로 전량 청산한 뒤 같은 수량을 반대 방향으로 진입',
    btnReverse:'전환',
    exitEditAria:'포지션 TP/SL 편집',
    edit:'편집',
    exitsFormAria:'포지션 익절·손절',
    tpPrice:'익절가 (TP)',
    slPrice:'손절가 (SL)',
    applyExits:'TP/SL 적용',
    exitFormNote:'최근 체결가 기준 · 도달 시 전량 청산 · 비워두면 해제',
    openOrdersAria:'미체결 주문 상세',
    thPlacedAt:'접수 시간',
    thOrder:'주문',
    thLimit:'지정가',
    thMarginOrQty:'증거금 / 청산 수량',
    cancel:'취소',
    fillsAria:'최근 체결 내역',
    thTime:'시간',
    thReason:'체결 사유',
    thSide:'방향',
    thFillPrice:'체결가',
    thFillQty:'체결 수량',
    thRemaining:'남은 포지션',
    thFee:'수수료',
    settingsSummary:'계좌 및 자동 청산 설정',
    closeShort:'숏 청산',
    closeLong:'롱 청산',
    longLimitOrder:'롱 지정가 주문',
    shortLimitOrder:'숏 지정가 주문',
    positionLineLabel:'모의 선물 진입가',
    limitCancelled:'지정가 주문을 취소했습니다.',
    chartOrderLabel:'{label} 지정가',
    limitChanged:'지정가를 {price}(으)로 변경했습니다.',
    checkingFill:'최근 체결가 확인 중…',
    noRecentFill:'최근 체결가를 확인할 수 없습니다.',
    exitCleared:'{label} 해제',
    exitSet:'{label} {price}',
    insufficient:'미체결 주문 증거금과 수수료를 포함해 주문 가능 예수금이 부족합니다.',
    mBalance:'예수금',
    mEquity:'순자산',
    mAvailable:'주문 가능',
    mReserved:'미체결 증거금·비용',
    mUsedMargin:'사용 증거금',
    mUnrealized:'미실현 손익',
    mRealized:'실현 손익',
    markAt:'기준가 {time}',
    markStale:'기준가 갱신 지연',
    markWaiting:'기준가 대기 중 · 최근 체결가 표시',
    quotesWaiting:'시세 대기 중',
    sideLong:'롱',
    sideShort:'숏',
    positionSide:'{side} {leverage}× · 무기한',
    over100:'100% 초과',
    reverseToShort:'숏 전환',
    reverseToLong:'롱 전환',
    noOpenOrders:'미체결 주문 없음',
    noFills:'체결 내역 없음',
    buy:'매수',
    sell:'매도',
    autoRunning:'자동연습 중 · {label} · {resolution} · {minutes}분 남음',
    cancelAria:'{label} 지정가 {price} 취소',
    limitFillFailed:'지정가 체결 실패 · {error}',
    busyQuotes:'시세 확인 중입니다. 잠시 후 다시 시도해주세요.',
    closeRatioRange:'청산 비율은 0% 초과 100% 이하여야 합니다.',
    limitPositive:'0보다 큰 지정가를 입력해주세요.',
    directionMismatch:'허용 방향에 맞는 주문을 선택해주세요.',
    noMinuteBar:'최근 1분봉 시세가 없습니다.',
    positionChanged:'시세 확인 중 포지션이 바뀌었습니다. 현재 포지션을 확인해주세요.',
    closeLimitPlaced:'청산 지정가 주문을 접수했습니다.',
    limitPlaced:'지정가 주문을 접수했습니다.',
    resetBlocked:'새 계좌를 만들려면 미체결을 취소하고 포지션을 청산한 뒤 자동연습을 중지해주세요.',
    confirmReset:'이 종목의 기존 모의매매 기록과 잔액을 초기화할까요?',
    capitalMin:'시작 예수금은 1 이상이어야 합니다.',
    capitalSet:'모의 예수금을 설정했습니다.',
    cancelFirst:'미체결 지정가를 취소하거나 체결한 뒤 자동연습을 시작해주세요.',
    needFeed:'선물 시세와 시간봉을 선택해주세요.',
    durationRange:'연습 시간은 1~10,080분이어야 합니다.',
    defaultStrategy:'선택한 전략',
    started:'시작 후 확정되는 새 신호부터 모의 체결합니다.',
    stoppedOrders:'전략 주문 중지 · 열린 포지션의 가격 기반 자동청산은 유지됩니다.',
    quoteGap:'시세 갱신 간격이 길어 자동 진입을 중지했습니다. 열린 포지션은 최신 봉으로 확인합니다.',
    timeUp:'연습 시간이 끝났습니다. 열린 포지션의 자동청산은 유지됩니다.',
    pollFailed:'시세·전략 확인 실패: {error}',
    quoteLost:'시세가 끊겨 자동연습을 중지했습니다.',
    replayStopped:'과거 재생을 시작해 자동연습을 중지했습니다.',
  },
  en:{
    exitTp:'TP',
    exitSl:'SL',
    tabPosition:'Position',
    tabOpenOrders:'Open orders',
    tabHistory:'Fills',
    tabAssets:'Assets',
    rLongEntry:'Long entry',
    rShortEntry:'Short entry',
    rLimitLongEntry:'Limit long entry',
    rLimitShortEntry:'Limit short entry',
    rReverseLong:'Close for reversal to long',
    rReverseShort:'Close for reversal to short',
    rExit:'Close all',
    rLimitExit:'Limit close',
    rPartialManual:'Manual partial close',
    rPartialTp:'Auto partial close',
    rTakeProfit:'Take profit',
    rStopLoss:'Stop loss',
    rTrailingStop:'Trailing stop',
    rLiquidation:'Simulated liquidation',
    nMargin:'Order margin',
    nLongLeverage:'Long leverage',
    nShortLeverage:'Short leverage',
    nFee:'Fee (bp)',
    nSlippage:'Slippage (bp)',
    nStopLoss:'Stop loss (%)',
    nTakeProfit:'Take profit (%)',
    nTrailing:'Trailing distance (%)',
    nTrailingActivation:'Trailing activation profit (%)',
    nPartialTrigger:'Partial close profit (%)',
    nPartialClose:'Auto close ratio (%)',
    title:'Futures simulated trading · Isolated margin',
    sectionAria:'Futures simulated trading',
    startCash:'Starting balance',
    resetAccount:'Create new simulated account',
    direction:'Allowed direction',
    dirBoth:'Long/Short',
    dirLong:'Long only',
    dirShort:'Short only',
    exitLegend:'Position auto-close',
    exitNote:'Price change relative to the average entry price. 0 turns the condition off. Trailing activation 0 activates right after entry. Edited close conditions apply to the next position.',
    orderType:'Order type',
    typeMarket:'Market',
    typeLimit:'Limit',
    limitPriceLabel:'Limit price',
    enterLong:'Enter long',
    enterShort:'Enter short',
    manualCloseRatio:'Manual close ratio (%)',
    closeByRatio:'Close by %',
    closeAll:'Close all',
    autoMinutes:'Auto practice (min)',
    autoStart:'Start strategy auto practice',
    autoStop:'Stop strategy auto practice',
    autoNote:'Enters automatically using the strategy chosen above and the settings at start time. Use manual orders after stopping auto practice. Simulated maintenance margin 0.5% · funding fees not included.',
    activityAria:'Futures trading overview',
    noPosition:'No open position',
    positionTableAria:'Position info and orders',
    thSymbol:'Symbol',
    thQtyNotional:'Qty / Notional',
    thEntry:'Entry price',
    thBreakEven:'Break-even',
    breakEvenTitle:'Price that reflects the current position\'s realized P&L and simulated fill costs',
    markPrice:'Mark price',
    lastFillPrice:'Last fill price',
    thLiq:'Simulated liq. price',
    thMarginRatio:'Margin ratio',
    thMargin:'Margin',
    thUnrealized:'Unrealized P&L / ROE',
    thClose:'Close position',
    thReverse:'Reverse',
    thExits:'Position TP/SL',
    isolated:'Isolated',
    closeGroupAria:'Position close order',
    closeTypeAria:'Close order type',
    closeLimitAria:'Close limit price',
    pricePlaceholder:'Price',
    closeRatioAria:'Close ratio (%)',
    btnClose:'Close',
    reverseTitle:'Close the whole position at market, then enter the same quantity in the opposite direction',
    btnReverse:'Reverse',
    exitEditAria:'Edit position TP/SL',
    edit:'Edit',
    exitsFormAria:'Position take profit / stop loss',
    tpPrice:'Take profit price (TP)',
    slPrice:'Stop loss price (SL)',
    applyExits:'Apply TP/SL',
    exitFormNote:'Based on last fill price · closes the whole position when reached · leave blank to clear',
    openOrdersAria:'Open order details',
    thPlacedAt:'Placed at',
    thOrder:'Order',
    thLimit:'Limit price',
    thMarginOrQty:'Margin / Close qty',
    cancel:'Cancel',
    fillsAria:'Recent fills',
    thTime:'Time',
    thReason:'Fill reason',
    thSide:'Side',
    thFillPrice:'Fill price',
    thFillQty:'Fill qty',
    thRemaining:'Remaining position',
    thFee:'Fee',
    settingsSummary:'Account & auto-close settings',
    closeShort:'Close short',
    closeLong:'Close long',
    longLimitOrder:'Long limit order',
    shortLimitOrder:'Short limit order',
    positionLineLabel:'Simulated futures entry',
    limitCancelled:'Limit order cancelled.',
    chartOrderLabel:'{label} limit',
    limitChanged:'Limit price changed to {price}.',
    checkingFill:'Checking last fill price…',
    noRecentFill:'Cannot verify the last fill price.',
    exitCleared:'{label} cleared',
    exitSet:'{label} {price}',
    insufficient:'Available balance is insufficient after including margin and fees of open orders.',
    mBalance:'Balance',
    mEquity:'Equity',
    mAvailable:'Available',
    mReserved:'Open order margin/cost',
    mUsedMargin:'Used margin',
    mUnrealized:'Unrealized P&L',
    mRealized:'Realized P&L',
    markAt:'Mark price {time}',
    markStale:'Mark price update delayed',
    markWaiting:'Waiting for mark price · showing last fill price',
    quotesWaiting:'Waiting for quotes',
    sideLong:'Long',
    sideShort:'Short',
    positionSide:'{side} {leverage}× · Perpetual',
    over100:'Over 100%',
    reverseToShort:'Reverse to short',
    reverseToLong:'Reverse to long',
    noOpenOrders:'No open orders',
    noFills:'No fills',
    buy:'Buy',
    sell:'Sell',
    autoRunning:'Auto practice running · {label} · {resolution} · {minutes} min left',
    cancelAria:'Cancel {label} limit {price}',
    limitFillFailed:'Limit fill failed · {error}',
    busyQuotes:'Checking quotes. Please try again shortly.',
    closeRatioRange:'Close ratio must be above 0% and at most 100%.',
    limitPositive:'Enter a limit price greater than 0.',
    directionMismatch:'Choose an order that matches the allowed direction.',
    noMinuteBar:'No recent 1-minute candle quotes.',
    positionChanged:'The position changed while checking quotes. Please review the current position.',
    closeLimitPlaced:'Close limit order placed.',
    limitPlaced:'Limit order placed.',
    resetBlocked:'To create a new account, cancel open orders, close the position and stop auto practice.',
    confirmReset:'Reset the existing simulated trading history and balance for this symbol?',
    capitalMin:'Starting balance must be at least 1.',
    capitalSet:'Simulated balance set.',
    cancelFirst:'Cancel or fill open limit orders before starting auto practice.',
    needFeed:'Select a futures symbol and timeframe.',
    durationRange:'Practice duration must be between 1 and 10,080 minutes.',
    defaultStrategy:'Selected strategy',
    started:'Simulated fills start from new signals confirmed after start.',
    stoppedOrders:'Strategy orders stopped · Price-based auto-close of the open position stays active.',
    quoteGap:'Auto entry stopped because quote updates were too far apart. The open position is checked against the latest candle.',
    timeUp:'Practice time is over. Auto-close of the open position stays active.',
    pollFailed:'Quote/strategy check failed: {error}',
    quoteLost:'Quotes were interrupted, so auto practice was stopped.',
    replayStopped:'Auto practice stopped because replay started.',
  },
});
type Key=Parameters<typeof t>[0];
const exitKinds:readonly FuturesPositionExit[]=['takeProfit','stopLoss'];
const exitLabelKeys={takeProfit:'exitTp',stopLoss:'exitSl'} as const;
const exitLabel=(kind:FuturesPositionExit)=>t(exitLabelKeys[kind]);
const activityTabs=[['position','tabPosition'],['open-orders','tabOpenOrders'],['history','tabHistory'],['assets','tabAssets']] as const;
type ActivityTab=typeof activityTabs[number][0];
const exitInputValue=(price:number|null)=>price===null?'':String(Number(price.toPrecision(15)));
const format=(n:number)=>n.toLocaleString(intlLocale(),{maximumFractionDigits:10});
const signed=(n:number,digits:number)=>n.toLocaleString(intlLocale(),{minimumFractionDigits:digits,maximumFractionDigits:digits,signDisplay:'exceptZero'});
const samePosition=(account:FuturesAccount,openedAt:number,target:1|-1)=>
  account.position?.openedAt===openedAt&&Math.sign(account.paper.position.quantity)===-target;
const reasonKeys:Record<string,Key>={'long-entry':'rLongEntry','short-entry':'rShortEntry','limit-long-entry':'rLimitLongEntry','limit-short-entry':'rLimitShortEntry','reverse-long':'rReverseLong','reverse-short':'rReverseShort',
  exit:'rExit','limit-exit':'rLimitExit','partial-manual':'rPartialManual','partial-tp':'rPartialTp','take-profit':'rTakeProfit','stop-loss':'rStopLoss',
  'trailing-stop':'rTrailingStop',liquidation:'rLiquidation'};

function fillLabel(fill:PaperFill):string {
  return futuresFillLabel(fill.reason);
}

export function futuresFillLabel(reason:string):string {
  const key=reasonKeys[reason];
  return key?t(key):reason;
}

function earliest(a:number,b:number){return a&&b?Math.min(a,b):a||b;}

function nextCandleOpen(time:number,resolution:string):number {
  if(resolution==='1M'){
    const date=new Date(time);
    return Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1);
  }
  return time+resolutionToMs(resolution);
}

async function liveActions(history:readonly Bar[],run:Run) {
  const actions=new Map<number,FuturesAction>();
  const {spec,code}=run.strategy;
  const targets=code===undefined?evaluateStrategy(history,spec):await runCodeStrategy(code,history,run.controller.signal);
  for(let i=1;i<history.length;i++){
    const time=nextCandleOpen(history[i]!.time,run.resolution);
    if(time>=run.firstOpen&&targets[i]!==targets[i-1])actions.set(time,{target:targets[i]!});
  }
  return actions;
}
type NumericSetting=Exclude<keyof FuturesSettings,'direction'>;
const numbers:readonly [NumericSetting,Key,number,string][]=[
  ['margin','nMargin',0.01,'any'],['longLeverage','nLongLeverage',1,'1'],['shortLeverage','nShortLeverage',1,'1'],
  ['feeBps','nFee',0,'0.1'],['slippageBps','nSlippage',0,'0.1'],
  ['stopLossPct','nStopLoss',0,'0.1'],['takeProfitPct','nTakeProfit',0,'0.1'],['trailingPct','nTrailing',0,'0.1'],
  ['trailingActivationPct','nTrailingActivation',0,'0.1'],['partialTriggerPct','nPartialTrigger',0,'0.1'],['partialClosePct','nPartialClose',0.1,'0.1'],
];

export function mountFuturesPractice(parent:HTMLElement,chart:Chart,feed:MarketDatafeed,review:TradeReview,readStrategy:()=>FuturesStrategy,isPaperMode:()=>boolean,tradingEnabled:boolean,activityHost:HTMLElement|null) {
  const section=document.createElement('section');
  section.id='futures-practice';
  section.hidden=true;
  section.setAttribute('aria-label',t('sectionAria'));
  const field=([key,label,min,step]:typeof numbers[number])=>
    `<label>${t(label)}<input id="futures-${key}" type="number" min="${min}" step="${step}" value="${defaultFuturesSettings[key]}" /></label>`;
  section.innerHTML=`<h3>${t('title')}</h3>
  <div id="futures-account-settings" class="practice-settings">
    <label>${t('startCash')}<input id="futures-capital" type="number" min="1" value="10000" /></label>
    <button type="button" id="futures-reset">${t('resetAccount')}</button>
  </div>
  <div id="futures-order-settings" class="practice-settings">${numbers.slice(0,5).map(field).join('')}
    <label>${t('direction')}<select id="futures-direction"><option value="both">${t('dirBoth')}</option><option value="long">${t('dirLong')}</option><option value="short">${t('dirShort')}</option></select></label>
  </div>
  <fieldset id="futures-exit-settings"><legend>${t('exitLegend')}</legend><div class="practice-settings">${numbers.slice(5).map(field).join('')}</div>
    <p class="practice-note">${t('exitNote')}</p></fieldset>
  <div class="practice-settings">
    <label>${t('orderType')}<select id="futures-order-type"><option value="market">${t('typeMarket')}</option><option value="limit">${t('typeLimit')}</option></select></label>
    <label id="futures-limit-price-wrap" hidden>${t('limitPriceLabel')}<input id="futures-limit-price" type="number" min="0" step="any" /></label>
  </div>
  <div id="futures-order-actions" class="practice-settings"><button type="button" id="futures-long">${t('enterLong')}</button><button type="button" id="futures-short">${t('enterShort')}</button>
    <label class="futures-inline-close">${t('manualCloseRatio')}<input id="futures-exit-pct" value="50" min="0.1" max="100" type="number" step="0.1" /></label>
    <button class="futures-inline-close" type="button" id="futures-partial">${t('closeByRatio')}</button><button class="futures-inline-close" type="button" id="futures-flat">${t('closeAll')}</button></div>
  <div class="practice-settings">
    <label>${t('autoMinutes')}<input id="futures-duration" type="number" min="1" max="10080" value="60" /></label>
    <button type="button" id="futures-start">${t('autoStart')}</button><button type="button" id="futures-stop">${t('autoStop')}</button></div>
  <p class="practice-note">${t('autoNote')}</p>
  <p id="futures-status" role="status"></p>
  <section id="futures-activity" aria-label="${t('activityAria')}">
    <header class="futures-dock-header">
      <div class="futures-tabs" role="tablist" aria-label="${t('activityAria')}">
        ${activityTabs.map(([id,label])=>`<button type="button" role="tab" id="futures-tab-${id}" aria-controls="futures-${id}" aria-selected="${id==='position'}" tabindex="${id==='position'?0:-1}">${t(label)}${id==='position'||id==='open-orders'?` <span id="futures-count-${id}">0</span>`:''}</button>`).join('')}
      </div>
      <span id="futures-quote-status"></span>
    </header>
    <section id="futures-position" role="tabpanel" aria-labelledby="futures-tab-position">
      <div id="futures-position-empty">${t('noPosition')}</div>
      <div id="futures-position-details" hidden>
        <div class="practice-table-wrap" tabindex="0" aria-label="${t('positionTableAria')}">
          <table>
            <thead><tr><th scope="col">${t('thSymbol')}</th><th scope="col">${t('thQtyNotional')}</th><th scope="col">${t('thEntry')}</th>
              <th scope="col" title="${t('breakEvenTitle')}">${t('thBreakEven')}</th>
              <th scope="col" id="futures-price-label">${t('markPrice')}</th><th scope="col">${t('thLiq')}</th>
              <th scope="col">${t('thMarginRatio')}</th><th scope="col">${t('thMargin')}</th><th scope="col">${t('thUnrealized')}</th>
              <th scope="col">${t('thClose')}</th><th scope="col">${t('thReverse')}</th><th scope="col">${t('thExits')}</th></tr></thead>
            <tbody><tr id="futures-position-row">
              <th scope="row" id="futures-position-symbol"><strong id="futures-position-ticker"></strong><small id="futures-position-side"></small></th>
              <td id="futures-position-size"><span id="futures-position-quantity"></span><small id="futures-position-notional"></small></td>
              <td id="futures-position-entry"></td><td id="futures-position-break-even"></td><td id="futures-position-price"></td>
              <td id="futures-position-liq"></td><td id="futures-position-risk"></td>
              <td id="futures-position-margin"><span id="futures-position-collateral"></span><small>${t('isolated')}</small></td>
              <td id="futures-position-pnl"><span id="futures-position-unrealized"></span><small id="futures-position-roe"></small></td>
              <td><div class="futures-position-close" role="group" aria-label="${t('closeGroupAria')}">
                <select id="futures-position-close-type" aria-label="${t('closeTypeAria')}"><option value="market">${t('typeMarket')}</option><option value="limit">${t('typeLimit')}</option></select>
                <input id="futures-position-limit" type="number" inputmode="decimal" min="0" step="any" aria-label="${t('closeLimitAria')}" placeholder="${t('pricePlaceholder')}" hidden />
                <label class="futures-close-percent">
                  <input id="futures-position-percent" type="number" inputmode="decimal" value="100" min="0.01" max="100" step="any" aria-label="${t('closeRatioAria')}" /><span aria-hidden="true">%</span>
                </label>
                <button type="button" id="futures-position-close">${t('btnClose')}</button>
              </div></td>
              <td><button type="button" id="futures-position-reverse" title="${t('reverseTitle')}">${t('btnReverse')}</button></td>
              <td><button type="button" id="futures-position-exit-edit" aria-expanded="false" aria-controls="futures-position-exits" aria-label="${t('exitEditAria')}">
                <span id="futures-position-tp-summary">—</span><span aria-hidden="true"> / </span><span id="futures-position-sl-summary">—</span><small>${t('edit')}</small>
              </button></td>
            </tr></tbody>
          </table>
        </div>
        <form id="futures-position-exits" class="futures-position-actions" aria-label="${t('exitsFormAria')}" aria-describedby="futures-position-exit-note" hidden>
          <label>${t('tpPrice')}<input id="futures-position-takeProfit" type="number" inputmode="decimal" min="0" step="any" /></label>
          <label>${t('slPrice')}<input id="futures-position-stopLoss" type="number" inputmode="decimal" min="0" step="any" /></label>
          <button type="submit" id="futures-position-exit-save">${t('applyExits')}</button>
          <p class="practice-note" id="futures-position-exit-note">${t('exitFormNote')}</p>
          <p class="practice-note" id="futures-position-exit-status" role="status"></p>
        </form>
      </div>
    </section>
    <section id="futures-open-orders" role="tabpanel" aria-labelledby="futures-tab-open-orders" hidden>
      <div class="practice-table-wrap" tabindex="0" aria-label="${t('openOrdersAria')}"><table>
        <thead><tr><th scope="col">${t('thPlacedAt')}</th><th scope="col">${t('thOrder')}</th><th scope="col">${t('thLimit')}</th><th scope="col">${t('thMarginOrQty')}</th><th scope="col">${t('cancel')}</th></tr></thead>
        <tbody id="futures-orders"></tbody>
      </table></div>
    </section>
    <section id="futures-history" role="tabpanel" aria-labelledby="futures-tab-history" hidden>
      <div class="practice-table-wrap" tabindex="0" aria-label="${t('fillsAria')}"><table>
        <thead><tr><th scope="col">${t('thTime')}</th><th scope="col">${t('thReason')}</th><th scope="col">${t('thSide')}</th><th scope="col">${t('thFillPrice')}</th><th scope="col">${t('thFillQty')}</th><th scope="col">${t('thRemaining')}</th><th scope="col">${t('thFee')}</th></tr></thead>
        <tbody id="futures-fills"></tbody>
      </table></div>
    </section>
    <section id="futures-assets" role="tabpanel" aria-labelledby="futures-tab-assets" hidden><div id="futures-metrics"></div></section>
    <p class="practice-note" id="futures-position-message" role="status"></p>
  </section>`;
  parent.prepend(section);
  const activity=section.querySelector<HTMLElement>('#futures-activity')!;
  if(activityHost){
    activityHost.append(activity);
    const settingsMenu=document.createElement('details');
    const settingsLabel=document.createElement('summary');
    settingsLabel.textContent=t('settingsSummary');
    settingsMenu.append(settingsLabel,section.querySelector('#futures-account-settings')!,section.querySelector('#futures-exit-settings')!);
    section.querySelector('#futures-order-actions')!.after(settingsMenu);
  }
  const el=<T extends HTMLElement=HTMLElement>(id:string)=>(section.querySelector<T>('#futures-'+id)??activity.querySelector<T>('#futures-'+id))!;
  const input=(id:string)=>el<HTMLInputElement>(id);
  const value=(id:string)=>Number(input(id).value);
  function showTab(selected:ActivityTab) {
    for(const [name] of activityTabs){
      const tab=el('tab-'+name);
      tab.setAttribute('aria-selected',String(name===selected));
      tab.tabIndex=name===selected?0:-1;
      el(name).hidden=name!==selected;
    }
  }
  for(const [index,[name]] of activityTabs.entries()){
    const tab=el<HTMLButtonElement>('tab-'+name);
    tab.onclick=()=>showTab(name);
    tab.onkeydown=event=>{
      const length=activityTabs.length;
      const next=event.key==='Home'?0:event.key==='End'?length-1:
        event.key==='ArrowLeft'?(index+length-1)%length:event.key==='ArrowRight'?(index+1)%length:null;
      if(next===null)return;
      event.preventDefault();
      const [target]=activityTabs[next]!;
      showTab(target);
      el('tab-'+target).focus();
    };
  }
  const closeType=el<HTMLSelectElement>('position-close-type');
  closeType.onchange=()=>{input('position-limit').hidden=closeType.value!=='limit';};
  function showExitEditor(visible:boolean) {
    el('position-exits').hidden=!visible;
    el('position-exit-edit').setAttribute('aria-expanded',String(visible));
  }
  el('position-exit-edit').onclick=()=>{
    const opening=el('position-exits').hidden===true;
    showExitEditor(opening);
    if(opening)input('position-takeProfit').focus();
  };
  const books=new Map<string,Book>();
  let renderedFills:readonly PaperFill[]|undefined;
  let renderedFillCount=-1;
  let renderedOrders='';
  let shown='',positionLine:LineHandle<PositionLineOptions>|null=null;
  let chartLoading=false;
  let positionInputsFor='';
  const exitEdits=new Set<Book>();
  const exitLines=new Map<FuturesPositionExit,{id:string;openedAt:number;side:1|-1;price:number;quantity:number;handle:LineHandle<OrderLineOptions>}>();
  const requests=new Set<string>();
  const orderLines=new Map<string,{price:number;quantity:number;handle:LineHandle<OrderLineOptions>}>();
  const key=(symbol:string)=>'fnc-futures-practice:'+symbol;
  const minuteStart=()=>Math.floor(Date.now()/minute)*minute;
  const symbol=()=>chart.symbolInfo?.symbol??'';
  function readSaved(id:string) {
    let saved:Pick<Book,'account'|'settings'|'fills'|'orders'>|undefined;
    try{
      const parsed=JSON.parse(localStorage.getItem(key(id))??'null');
      if(parsed){validateFuturesSettings(parsed.settings);if(Number.isFinite(parsed.account?.paper?.cash)&&Array.isArray(parsed.fills))saved=parsed;}
    }catch{}
    return saved;
  }
  function getBook(id:string) {
    const existing=books.get(id);
    if(existing)return existing;
    const saved=readSaved(id);
    const book:Book={orders:Array.isArray(saved?.orders)?saved.orders:[],account:saved?.account??createFuturesAccount(10000),settings:saved?.settings??{...defaultFuturesSettings},
      fills:saved?.fills??[],tradePrice:0,lastMinute:minuteStart(),run:null,message:'',exitMessage:'',busy:false};
    books.set(id,book);
    return book;
  }
  function save(id:string,book:Book) {
    localStorage.setItem(key(id),JSON.stringify({account:book.account,settings:book.settings,orders:book.orders,fills:book.fills.slice(-2000)}));
  }
  function settings():FuturesSettings {
    const result={...defaultFuturesSettings,direction:el<HTMLSelectElement>('direction').value as FuturesSettings['direction']};
    for(const [name] of numbers)result[name]=value(name);
    validateFuturesSettings(result);
    return result;
  }
  const leverageFor=(target:1|-1,plan:FuturesSettings)=>target===1?plan.longLeverage:plan.shortLeverage;
  const orderCollateral=(target:1|-1,plan:FuturesSettings)=>plan.margin*(1+leverageFor(target,plan)*plan.feeBps/10000);
  const reserved=(book:Book)=>book.orders.reduce((sum,order)=>sum+(order.close?0:orderCollateral(order.target,order.settings)),0);
  function checkCollateral(book:Book,target:1|-1,plan:FuturesSettings,price:number,releasing=false) {
    const metrics=futuresMetrics(book.account,price);
    const release=releasing&&Math.sign(book.account.paper.position.quantity)===-target?metrics.margin:0;
    if(metrics.available+release-reserved(book)+1e-8<orderCollateral(target,plan)){
      throw Error(t('insufficient'));
    }
  }
  const limitLabel=(order:LimitOrder)=>order.close?t(order.target===1?'closeShort':'closeLong'):t(order.target===1?'enterLong':'enterShort');
  const orderType=el<HTMLSelectElement>('order-type');
  orderType.onchange=()=>{
    const limit=orderType.value==='limit';
    el('limit-price-wrap').hidden=!limit;
    el('long').textContent=t(limit?'longLimitOrder':'enterLong');
    el('short').textContent=t(limit?'shortLimitOrder':'enterShort');
  };

  function updateReview(book:Book) {
    review.setInternalTrades(book.fills,t('sectionAria'));
    positionLine?.remove();positionLine=null;
    const {quantity,averagePrice}=book.account.paper.position;
    if(quantity)positionLine=chart.addPositionLine({price:averagePrice,quantity:Math.abs(quantity),side:quantity>0?'long':'short',label:t('positionLineLabel'),pnlPrecision:2});
  }
  function cancelLimit(id:string,book:Book,orderId:string) {
    if(!book.orders.some(order=>order.id===orderId))return;
    book.orders=book.orders.filter(order=>order.id!==orderId);
    book.message=t('limitCancelled');
    save(id,book);
    if(symbol()===id)render();
  }
  function syncOrderLines(id='',book?:Book) {
    const orders=chartLoading||chart.replay.active?[]:book?.orders??[];
    const active=new Set(orders.map(order=>order.id));
    for(const [key,line] of orderLines){
      if(!active.has(key)){line.handle.remove();orderLines.delete(key);}
    }
    if(!book)return;
    for(const order of orders){
      const size=order.close?Math.min(order.close.quantity,Math.abs(book.account.paper.position.quantity)):
        order.settings.margin*leverageFor(order.target,order.settings)/order.price;
      const quantity=Number(size.toPrecision(5));
      const line=orderLines.get(order.id);
      if(line){
        if(line.price!==order.price||line.quantity!==quantity){
          line.price=order.price;line.quantity=quantity;line.handle.update({price:order.price,quantity});
        }
        continue;
      }
      const handle=chart.addOrderLine({
        price:order.price,quantity,side:order.target===1?'buy':'sell',label:t('chartOrderLabel',{label:limitLabel(order)}),
        onMove:price=>{
          const current=book.orders.find(item=>item.id===order.id);
          if(!current||symbol()!==id||chartLoading||chart.replay.active||!Number.isFinite(price)||price<=0)return false;
          if(current.price===price)return true;
          // A modified order must not fill against prices observed before the change.
          book.orders=[...book.orders.filter(item=>item.id!==current.id),{...current,price,placedAt:Date.now()}];
          book.message=t('limitChanged',{price:format(price)});
          save(id,book);render();
          return true;
        },
        onCancel:()=>{if(symbol()===id&&!chart.replay.active)cancelLimit(id,book,order.id);},
      });
      orderLines.set(order.id,{price:order.price,quantity,handle});
    }
  }
  function syncExitLines(id='',book?:Book) {
    const position=activityHost&&!chartLoading&&!chart.replay.active?book?.account.position:null;
    const levels=position&&book?futuresPositionExitPrices(book.account):null;
    const qty=book?.account.paper.position.quantity??0;
    const side=qty>0?-1:1;
    const quantity=Number(Math.abs(qty).toPrecision(5));
    for(const kind of exitKinds){
      const price=levels?.[kind];
      let line=exitLines.get(kind);
      if(line&&(price==null||line.id!==id||line.openedAt!==position?.openedAt||line.side!==side)){
        line.handle.remove();exitLines.delete(kind);line=undefined;
      }
      if(price==null||!book||!position)continue;
      if(line){
        if(line.price!==price||line.quantity!==quantity){
          line.price=price;line.quantity=quantity;line.handle.update({price,quantity});
        }
        continue;
      }
      const openedAt=position.openedAt;
      const handle=chart.addOrderLine({
        price,quantity,side:side===1?'buy':'sell',positionExit:kind,label:exitLabel(kind),
        onMove:price=>editPositionExits(id,book,{[kind]:price},openedAt,side),
        onCancel:()=>void editPositionExits(id,book,{[kind]:null},openedAt,side),
      });
      exitLines.set(kind,{id,openedAt,side,price,quantity,handle});
    }
  }
  function syncExitInputs(book:Book,reset:boolean) {
    const levels=futuresPositionExitPrices(book.account);
    const disabled=chartLoading||chart.replay.active||exitEdits.has(book);
    for(const kind of exitKinds){
      const field=input('position-'+kind);
      const text=exitInputValue(levels[kind]);
      if(reset||field.value===field.defaultValue)field.value=text;
      field.defaultValue=text;
      field.disabled=disabled;
    }
    el('position-tp-summary').textContent=levels.takeProfit===null?'—':positionPrice(levels.takeProfit);
    el('position-sl-summary').textContent=levels.stopLoss===null?'—':positionPrice(levels.stopLoss);
    el<HTMLButtonElement>('position-exit-save').disabled=disabled;
    el('position-exit-status').textContent=book.exitMessage;
  }
  async function editPositionExits(id:string,book:Book,patch:FuturesPositionExitPatch,openedAt:number,side:1|-1):Promise<boolean> {
    const canEdit=()=>symbol()===id&&!chartLoading&&!chart.replay.active&&samePosition(book.account,openedAt,side);
    if(!canEdit()||exitEdits.has(book))return false;
    exitEdits.add(book);
    book.exitMessage=t('checkingFill');
    syncExitInputs(book,false);
    try{
      let reference=0;
      if(exitKinds.some(kind=>typeof patch[kind]==='number')){
        const snapshot=await feed.alertSnapshot(id,'1');
        const bar=snapshot.bars.at(-1);
        if(!canEdit())return false;
        if(!bar||Date.now()-bar.time>180_000)throw Error(t('noRecentFill'));
        reference=bar.close;
      }
      const updated=setFuturesPositionExits(book.account,patch,reference,Date.now());
      const previous=book.account;
      book.account=updated;
      try{save(id,book);}
      catch(error){book.account=previous;throw error;}
      const levels=futuresPositionExitPrices(updated);
      for(const kind of exitKinds){
        if(patch[kind]!==undefined)input('position-'+kind).value=exitInputValue(levels[kind]);
      }
      const changes=exitKinds.filter(kind=>patch[kind]!==undefined).map(kind=>{
        const price=levels[kind];
        return price===null?t('exitCleared',{label:exitLabel(kind)}):t('exitSet',{label:exitLabel(kind),price:format(price)});
      });
      book.exitMessage=changes.join(' · ');
      return true;
    }catch(error){
      book.exitMessage=error instanceof Error?error.message:String(error);
      return false;
    }finally{
      exitEdits.delete(book);
      if(symbol()===id)render();
    }
  }
  el<HTMLFormElement>('position-exits').onsubmit=event=>{
    event.preventDefault();
    const id=symbol(),book=books.get(id),position=book?.account.position;
    if(!book||!position)return;
    const patch:FuturesPositionExitPatch={};
    const tick=chart.symbolInfo?.tickSize??0;
    for(const kind of exitKinds){
      const field=input('position-'+kind);
      if(field.value!==field.defaultValue)patch[kind]=field.value===''?null:roundToTick(field.valueAsNumber,tick);
    }
    if(Object.keys(patch).length)void editPositionExits(id,book,patch,position.openedAt,book.account.paper.position.quantity>0?-1:1);
  };
  function positionPrice(number:number) {
    const digits=Math.min(chart.symbolInfo?.pricePrecision??2,12);
    return number.toLocaleString(intlLocale(),{minimumFractionDigits:digits,maximumFractionDigits:digits});
  }
  function renderValuations(id:string,book:Book) {
    const {position}=book.account;
    const {quantity,averagePrice}=book.account.paper.position;
    const quote=book.markQuote;
    const fresh=quote&&Date.now()-quote.time<=12_000;
    const price=quote?.price??(book.tradePrice||(chart.replay.active?0:chart.bars.at(-1)?.close)||0);
    const {wallet,equity,available,margin,unrealized,marginRatio,notional}=futuresMetrics(book.account,price||averagePrice);
    const liq=futuresLiquidationPrice(book.account);
    const rows=[[t('mBalance'),format(wallet)],[t('mEquity'),format(equity)],[t('mAvailable'),format(Math.max(0,available-reserved(book)))],
      [t('mReserved'),format(reserved(book))],[t('mUsedMargin'),format(margin)],[t('mUnrealized'),price?format(unrealized):'—'],
      [t('mRealized'),format(book.account.paper.realizedPnl)]];
    el('metrics').replaceChildren(...rows.map(([label,n])=>{
      const item=document.createElement('div'),name=document.createElement('span'),amount=document.createElement('b');
      name.textContent=label!;amount.textContent=n!;item.append(name,amount);return item;
    }));
    el('quote-status').textContent=!position?'':fresh?t('markAt',{time:new Date(quote.time).toLocaleTimeString(intlLocale())}):
      quote?t('markStale'):price?t('markWaiting'):t('quotesWaiting');
    if(!position)return;
    const side=quantity>0?'long':'short';
    const ticker=id.slice(prefix.length),quoteAsset=ticker.endsWith('USDC')?'USDC':'USDT';
    const breakEven=futuresBreakEvenPrice(book.account);
    el('position-row').dataset.side=side;
    el('position-ticker').textContent=ticker;
    el('position-side').textContent=t('positionSide',{side:t(side==='long'?'sideLong':'sideShort'),leverage:position.leverage});
    el('position-quantity').textContent=`${format(Math.abs(quantity))} ${ticker.slice(0,-quoteAsset.length)}`;
    el('position-notional').textContent=price?`${signed(Math.sign(quantity)*notional,2)} ${quoteAsset}`:'—';
    el('position-entry').textContent=positionPrice(averagePrice);
    el('position-break-even').textContent=breakEven===null?'—':positionPrice(breakEven);
    el('price-label').textContent=t(quote||!price?'markPrice':'lastFillPrice');
    el('position-price').textContent=price?positionPrice(price):'—';
    el('position-liq').textContent=liq===null?'—':positionPrice(liq);
    el('position-risk').textContent=!price||marginRatio===null?'—':Number.isFinite(marginRatio)?`${(marginRatio*100).toFixed(2)}%`:t('over100');
    el('position-collateral').textContent=`${format(margin)} ${quoteAsset}`;
    const pnl=el('position-pnl');
    el('position-unrealized').textContent=price?`${signed(unrealized,2)} ${quoteAsset}`:'—';
    el('position-roe').textContent=price?`${signed(100*unrealized/margin,2)}%`:'';
    pnl.dataset.sign=!price||!unrealized?'flat':unrealized>0?'positive':'negative';
  }
  async function refreshMark() {
    const id=symbol(),book=books.get(id);
    if(!activityHost||!book?.account.position||chartLoading||chart.replay.active||requests.has(id))return;
    requests.add(id);
    try{
      const quote=await feed.binancePerp.markPrice(id);
      if(quote.time>=(book.markQuote?.time??0))book.markQuote=quote;
    }catch{
      // Keep the most recent quote visible with its stale status.
    }finally{
      requests.delete(id);
      if(id===symbol()&&!chart.replay.active)renderValuations(id,book);
    }
  }
  function render(syncReview=false) {
    const id=symbol();section.hidden=!tradingEnabled||!id.startsWith(prefix);activity.hidden=section.hidden;
    if(activityHost)document.body.classList.toggle('futures-workspace',!section.hidden);
    if(section.hidden){positionLine?.remove();positionLine=null;shown='';syncOrderLines();syncExitLines();return;}
    const book=getBook(id);
    syncOrderLines(id,book);
    syncExitLines(id,book);
    if(shown!==id) {
      shown=id;input('capital').value=String(book.account.paper.initialCapital);
      for(const [name] of numbers)input(name).value=String(book.settings[name]);
      el<HTMLSelectElement>('direction').value=book.settings.direction;
      syncReview=true;
    }
    renderValuations(id,book);
    const position=book.account.position;
    const qty=book.account.paper.position.quantity;
    el('count-position').textContent=position?'1':'0';
    el('count-open-orders').textContent=String(book.orders.length);
    el('position-empty').hidden=!!position;
    el('position-details').hidden=!position;
    if(position){
      const identity=`${id}:${position.openedAt}:${Math.sign(qty)}`;
      const reset=positionInputsFor!==identity;
      if(reset){
        positionInputsFor=identity;
        book.exitMessage='';
        input('position-percent').value='100';
        input('position-limit').value='';
        input('position-limit').hidden=true;
        closeType.value='market';
        showExitEditor(false);
      }
      el<HTMLButtonElement>('position-reverse').textContent=t(qty>0?'reverseToShort':'reverseToLong');
      syncExitInputs(book,reset);
    }else positionInputsFor='';
    const orderDisabled=book.busy||!!book.run||!position||chart.replay.active;
    for(const name of ['position-close','position-reverse']){
      el<HTMLButtonElement>(name).disabled=orderDisabled;
    }
    closeType.disabled=orderDisabled;
    input('position-percent').disabled=orderDisabled;
    input('position-limit').disabled=orderDisabled;
    el('position-message').textContent=book.message;
    el('status').textContent=[book.run?t('autoRunning',{label:book.run.label,resolution:book.run.resolution,minutes:Math.max(0,Math.ceil((book.run.ends-Date.now())/minute))}):'',
      book.message].filter(Boolean).join(' · ');
    for(const id of ['reset','long','short','partial','flat','start','stop']){
      const reducing=id==='partial'||id==='flat';
      el<HTMLButtonElement>(id).disabled=id==='stop'?!book.run:book.busy||!!book.run||(reducing&&!book.account.position);
    }
    const orderKey=JSON.stringify([id,qty,book.orders]);
    if(orderKey!==renderedOrders){
      renderedOrders=orderKey;
      const pending=el<HTMLTableSectionElement>('orders');
      pending.replaceChildren();
      for(const order of book.orders){
        const row=pending.insertRow();
        const amount=order.close?format(Math.min(order.close.quantity,Math.abs(qty))):format(order.settings.margin);
        for(const text of [new Date(order.placedAt).toLocaleString(intlLocale()),limitLabel(order),positionPrice(order.price),amount]){
          row.insertCell().textContent=text;
        }
        const cancel=document.createElement('button');
        cancel.type='button';cancel.textContent=t('cancel');
        cancel.setAttribute('aria-label',t('cancelAria',{label:limitLabel(order),price:format(order.price)}));
        cancel.onclick=()=>{
          cancelLimit(id,book,order.id);
          (pending.querySelector('button')??el('tab-open-orders')).focus();
        };
        row.insertCell().append(cancel);
      }
      if(!book.orders.length){
        const cell=pending.insertRow().insertCell();cell.colSpan=5;cell.textContent=t('noOpenOrders');
      }
    }
    if(renderedFills!==book.fills||renderedFillCount!==book.fills.length){
      renderedFills=book.fills;
      renderedFillCount=book.fills.length;
      const fills=el<HTMLTableSectionElement>('fills');
      fills.replaceChildren();
      for(const fill of book.fills.slice(-200).reverse()){
        const row=fills.insertRow();
        const after=fill.positionAfter;
        const remaining=after?`${t(after>0?'sideLong':'sideShort')} ${format(Math.abs(after))}`:'0';
        for(const text of [new Date(fill.time).toLocaleString(intlLocale()),fillLabel(fill),
          t(fill.side==='buy'?'buy':'sell'),positionPrice(fill.price),format(fill.quantity),remaining,format(fill.fee)]){
          row.insertCell().textContent=text;
        }
      }
      if(!book.fills.length){
        const cell=fills.insertRow().insertCell();cell.colSpan=7;cell.textContent=t('noFills');
      }
    }
    if(!isPaperMode()){positionLine?.remove();positionLine=null;}
    else if(syncReview)updateReview(book);
  }
  function stop(book:Book,message:string) {
    book.run?.controller.abort();book.run=null;book.message=message;
  }
  function apply(book:Book,result:ReturnType<typeof futuresOrder>) {
    book.account=result.account;
    if(result.fills.length){
      book.orders=book.orders.filter(order=>!order.close||samePosition(book.account,order.close.openedAt,order.target));
      book.fills.push(...result.fills);
      book.message=result.fills.map(fillLabel).join(' · ');
    }
    if(result.error)book.message=result.error;
    return !!result.fills.length;
  }
  section.addEventListener('change',()=>{
    const id=symbol();if(!id.startsWith(prefix))return;
    const book=getBook(id);
    try{book.settings=settings();save(id,book);}
    catch(error){book.message=String(error);render();}
  });
  function fillLimit(book:Book,order:LimitOrder,price:number,time:number) {
    if(!book.orders.some(item=>item.id===order.id))return;
    book.orders=book.orders.filter(item=>item.id!==order.id);
    try {
      if(order.close){
        apply(book,reduceFuturesLimit(book.account,{target:order.target,...order.close},price,time));
      }else{
        checkCollateral(book,order.target,order.settings,price,true);
        apply(book,futuresOrder(book.account,{target:order.target,limit:true},price,time,order.settings));
      }
    }catch(error){book.message=t('limitFillFailed',{error:error instanceof Error?error.message:String(error)});}
  }
  async function manual(action:ManualAction) {
    const id=symbol(),book=getBook(id);
    if(!tradingEnabled||!id.startsWith(prefix)||book.run||chart.replay.active)return;
    if(book.busy){
      book.message=t('busyQuotes');
      render();
      return;
    }
    const reverse='reverse' in action;
    const target=reverse?0:action.target;
    const close=!reverse&&action.target===0?action:null;
    const percent=close?.percent??100;
    const limit=target&&orderType.value==='limit'?value('limit-price'):close?.limitPrice;
    const initialPosition=book.account.position;
    const closingSide=book.account.paper.position.quantity>0?-1:1;
    if(!target&&!initialPosition)return;
    if(!Number.isFinite(percent)||percent<=0||percent>100){
      book.message=t('closeRatioRange');render();return;
    }
    if(limit!==undefined&&(!Number.isFinite(limit)||limit<=0)){
      book.message=t('limitPositive');render();input(target?'limit-price':'position-limit').focus();return;
    }
    book.busy=true;render();
    try{
      const plan=target||reverse?settings():book.settings;
      const snapshot=await feed.alertSnapshot(id,'1');
      const quote=snapshot.bars.at(-1);
      if(symbol()!==id||chart.replay.active)return;
      if(target===1&&plan.direction==='short'||target===-1&&plan.direction==='long')throw Error(t('directionMismatch'));
      if(!quote||Date.now()-quote.time>180_000)throw Error(t('noMinuteBar'));
      if(book.account.position||book.orders.length)processRisk(book,snapshot.bars,snapshot.requestedAt);
      book.tradePrice=quote.close;
      const time=Date.now();
      if(initialPosition&&!target&&!samePosition(book.account,initialPosition.openedAt,closingSide)){
        throw Error(t('positionChanged'));
      }
      if(reverse){
        apply(book,reverseFuturesPosition(book.account,quote.close,time,plan,reserved(book)));
      }else if(limit!==undefined){
        const side=target||closingSide;
        const marketable=side*(quote.close-limit)<=0;
        const orderData={id:crypto.randomUUID(),target:side,price:limit,placedAt:time};
        let order:LimitOrder;
        if(close&&initialPosition){
          order={...orderData,close:{quantity:Math.abs(book.account.paper.position.quantity)*(percent/100),openedAt:initialPosition.openedAt}};
        }else{
          checkCollateral(book,side,plan,quote.close,marketable);
          order={...orderData,settings:plan};
        }
        book.orders.push(order);
        if(marketable)fillLimit(book,order,quote.close,time);
        else book.message=t(order.close?'closeLimitPlaced':'limitPlaced');
      }else{
        if(target&&book.orders.length&&Math.sign(book.account.paper.position.quantity)!==target){
          checkCollateral(book,target,plan,quote.close,true);
        }
        apply(book,futuresOrder(book.account,{target,percent},quote.close,time,plan));
      }
      if(isPaperMode())review.showInternal();
    }catch(error){book.message=error instanceof Error?error.message:String(error);}
    finally{book.busy=false;save(id,book);if(symbol()===id){render(true);void refreshMark();}}
  }
  el('long').onclick=()=>void manual({target:1});
  el('short').onclick=()=>void manual({target:-1});
  el('flat').onclick=()=>void manual({target:0});
  el('partial').onclick=()=>void manual({target:0,percent:value('exit-pct')});
  el('position-close').onclick=()=>void manual({target:0,percent:value('position-percent'),
    ...(closeType.value==='limit'?{limitPrice:value('position-limit')}:{})});
  el('position-reverse').onclick=()=>void manual({reverse:true});
  el('reset').onclick=()=>{
    const id=symbol(),book=getBook(id);
    if(book.run||book.account.position||book.orders.length){book.message=t('resetBlocked');render();return;}
    if(book.fills.length&&!window.confirm(t('confirmReset')))return;
    try{
      const capital=value('capital');
      if(capital<1)throw Error(t('capitalMin'));
      book.account=createFuturesAccount(capital);book.fills=[];book.message=t('capitalSet');
      save(id,book);
    }catch(error){book.message=String(error);}
    render(true);
  };
  el('start').onclick=()=>{
    const id=symbol(),book=getBook(id),resolution=chart.currentResolution;
    if(!tradingEnabled||book.run||chart.replay.active)return;
    try{
      if(book.orders.length)throw Error(t('cancelFirst'));
      if(!resolution||!chart.bars.length)throw Error(t('needFeed'));
      const duration=value('duration'),strategy=readStrategy(),plan=settings();
      if(!Number.isFinite(duration)||duration<1||duration>10080)throw Error(t('durationRange'));
      if(strategy.spec.kind==='macd-risk'){
        plan.stopLossPct=earliest(plan.stopLossPct,strategy.spec.stopLossPct);
        plan.takeProfitPct=earliest(plan.takeProfitPct,strategy.spec.takeProfitPct);
      }
      if(strategy.code===undefined)evaluateStrategy(chart.bars,strategy.spec);
      const startedAt=Date.now();
      const label=parent.closest('#practice-panel')?.querySelector<HTMLSelectElement>('#practice-strategy')?.selectedOptions[0]?.textContent??t('defaultStrategy');
      book.run={strategy,label,settings:plan,resolution,startedAt,firstOpen:Math.ceil(startedAt/minute)*minute,ends:startedAt+duration*minute,controller:new AbortController()};
      if(!book.account.position)book.lastMinute=Math.floor(startedAt/minute)*minute-1;
      book.message=t('started');
      render();
      void poll(id,book);
    }catch(error){book.message=String(error);render();}
  };
  el('stop').onclick=()=>{stop(getBook(symbol()),t('stoppedOrders'));render();};
  function processRisk(book:Book,bars:readonly Bar[],cutoff:number) {
    let changed=false;
    for(const bar of bars)if(bar.time>book.lastMinute&&bar.time+minute<=cutoff){
      if(book.orders.length){
        const atOpen={...bar,high:bar.open,low:bar.open,close:bar.open};
        changed=apply(book,futuresRisk(book.account,atOpen))||changed;
        for(const order of book.orders){
          const price=futuresLimitPrice(order,bar,bar.time);
          if(price!==null){fillLimit(book,order,price,bar.time);changed=true;}
        }
      }
      changed=apply(book,futuresRisk(book.account,bar))||changed;
      for(const order of book.orders){
        const price=futuresLimitPrice(order,bar,bar.time+minute);
        if(price!==null){fillLimit(book,order,price,bar.time+minute-1);changed=true;}
      }
      changed=apply(book,futuresPositionExitAtPrice(book.account,bar.close,bar.time+minute-1))||changed;
      book.lastMinute=bar.time;
    }
    const latest=bars.at(-1);
    if(latest&&latest.time<=cutoff&&latest.time+minute>cutoff){
      changed=apply(book,futuresPositionExitAtPrice(book.account,latest.close,cutoff))||changed;
      for(const order of book.orders){
        if(cutoff>=order.placedAt&&order.target*(latest.close-order.price)<=0){
          fillLimit(book,order,latest.close,cutoff);changed=true;
        }
      }
    }
    return changed;
  }
  async function poll(id:string,book:Book) {
    if(book.busy||(!book.run&&!book.account.position&&!book.orders.length))return;
    book.busy=true;
    const run=book.run;
    let changed=false;
    try{
      const minuteRequest=feed.alertSnapshot(id,'1');
      const upperRequest=!run||run.resolution==='1'?minuteRequest:feed.alertSnapshot(id,run.resolution);
      const [lower,upper]=await Promise.all([minuteRequest,upperRequest]);
      const cutoff=Math.min(lower.requestedAt,upper.requestedAt);
      book.tradePrice=lower.bars.at(-1)?.close??book.tradePrice;
      if(run&&book.run===run&&cutoff-Math.max(book.lastMinute,run.startedAt)>5*minute){
        stop(book,t('quoteGap'));
        book.lastMinute=Math.floor(cutoff/minute)*minute-2*minute;
      }
      if(run&&book.run===run&&Date.now()<run.ends){
        const history=closedBars(upper.bars,run.resolution,cutoff,upper.session,upper.timezone);
        const orders=await liveActions(history,run);
        if(book.run===run&&!chart.replay.active){
          for(const bar of lower.bars)if(bar.time>book.lastMinute&&bar.time+minute<=cutoff){
            const signal=bar.time<run.ends?orders.get(bar.time):undefined;
            changed=apply(book,stepFuturesMinute(book.account,bar,run.settings,signal))||changed;
            changed=apply(book,futuresPositionExitAtPrice(book.account,bar.close,bar.time+minute-1))||changed;
            book.lastMinute=bar.time;
          }
          const latest=lower.bars.at(-1);
          if(latest&&latest.time<=cutoff&&latest.time+minute>cutoff){
            changed=apply(book,futuresPositionExitAtPrice(book.account,latest.close,cutoff))||changed;
          }
        }
      }
      if(!book.run||book.run!==run)changed=processRisk(book,lower.bars,cutoff)||changed;
      if(run&&book.run===run&&Date.now()>=run.ends){
        stop(book,t('timeUp'));
        changed=processRisk(book,lower.bars,cutoff)||changed;
      }
      if(changed||book.account.position){
        save(id,book);
        if(changed&&symbol()===id&&isPaperMode())review.showInternal();
      }
    }catch(error){
      if(run&&book.run!==run)return;
      book.message=t('pollFailed',{error:String(error)});
      if(run&&Date.now()-Math.max(run.startedAt,book.lastMinute)>5*minute)stop(book,t('quoteLost'));
    }finally{book.busy=false;if(symbol()===id)render(changed);}
  }
  const timer=tradingEnabled?window.setInterval(()=>{for(const [id,book] of books)void poll(id,book);},15_000):undefined;
  const markTimer=tradingEnabled&&activityHost?window.setInterval(()=>void refreshMark(),3_000):undefined;
  chart.on('loadingChange',loading=>{
    chartLoading=loading;
    if(loading){syncOrderLines();syncExitLines();}
    else if(tradingEnabled){render();void refreshMark();}
  });
  chart.on('replayChange',event=>{
    if(event.active)for(const book of books.values())if(book.run)stop(book,t('replayStopped'));
    if(tradingEnabled)render();
  });
  window.addEventListener('pagehide',()=>{clearInterval(timer);clearInterval(markTimer);for(const book of books.values())book.run?.controller.abort();});
  return {render,currentFills:()=>getBook(symbol()).fills,hideLine(){positionLine?.remove();positionLine=null;}};

}
