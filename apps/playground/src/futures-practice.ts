import {closedBars,createFuturesAccount,defaultFuturesSettings,evaluateStrategy,resolutionToMs,
  futuresBreakEvenPrice,futuresLimitPrice,futuresLiquidationPrice,futuresMetrics,futuresOrder,futuresRisk,reduceFuturesLimit,reverseFuturesPosition,validateFuturesSettings,
  futuresPositionExitAtPrice,futuresPositionExitPrices,roundToTick,setFuturesPositionExits,type FuturesPositionExit,type FuturesPositionExitPatch,
  stepFuturesMinute,type Bar,type Chart,type FuturesAccount,type FuturesAction,type FuturesSettings,
  type LineHandle,type OrderLineOptions,type PaperFill,type PositionLineOptions,type StrategySpec} from '@funnest/charts';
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
const exitKinds:readonly FuturesPositionExit[]=['takeProfit','stopLoss'];
const exitLabels={takeProfit:'익절 TP',stopLoss:'손절 SL'};
const activityTabs=[['position','포지션'],['open-orders','미체결 주문'],['history','체결 내역'],['assets','자산']] as const;
type ActivityTab=typeof activityTabs[number][0];
const exitInputValue=(price:number|null)=>price===null?'':String(Number(price.toPrecision(15)));
const format=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:10});
const signed=(n:number,digits:number)=>n.toLocaleString('ko-KR',{minimumFractionDigits:digits,maximumFractionDigits:digits,signDisplay:'exceptZero'});
const samePosition=(account:FuturesAccount,openedAt:number,target:1|-1)=>
  account.position?.openedAt===openedAt&&Math.sign(account.paper.position.quantity)===-target;
const reasons:Record<string,string>={'long-entry':'롱 진입','short-entry':'숏 진입','limit-long-entry':'지정가 롱 진입','limit-short-entry':'지정가 숏 진입','reverse-long':'롱 전환 청산','reverse-short':'숏 전환 청산',
  exit:'전량 청산','limit-exit':'지정가 청산','partial-manual':'수동 분할청산','partial-tp':'조건 분할청산','take-profit':'익절','stop-loss':'손절',
  'trailing-stop':'트레일링 스톱',liquidation:'모의 강제청산'};

function fillLabel(fill:PaperFill):string {
  return futuresFillLabel(fill.reason);
}

export function futuresFillLabel(reason:string):string {
  return reasons[reason]??reason;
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
const numbers:readonly [NumericSetting,string,number,string][]=[
  ['margin','주문 증거금',0.01,'any'],['longLeverage','롱 배수',1,'1'],['shortLeverage','숏 배수',1,'1'],
  ['feeBps','수수료 (bp)',0,'0.1'],['slippageBps','슬리피지 (bp)',0,'0.1'],
  ['stopLossPct','손절 (%)',0,'0.1'],['takeProfitPct','익절 (%)',0,'0.1'],['trailingPct','트레일링 거리 (%)',0,'0.1'],
  ['trailingActivationPct','트레일링 활성 수익 (%)',0,'0.1'],['partialTriggerPct','분할청산 수익 (%)',0,'0.1'],['partialClosePct','자동 청산 비율 (%)',0.1,'0.1'],
];

export function mountFuturesPractice(parent:HTMLElement,chart:Chart,feed:MarketDatafeed,review:TradeReview,readStrategy:()=>FuturesStrategy,isPaperMode:()=>boolean,tradingEnabled:boolean,activityHost:HTMLElement|null) {
  const section=document.createElement('section');
  section.id='futures-practice';
  section.hidden=true;
  section.setAttribute('aria-label','선물 모의매매');
  const field=([key,label,min,step]:typeof numbers[number])=>
    `<label>${label}<input id="futures-${key}" type="number" min="${min}" step="${step}" value="${defaultFuturesSettings[key]}" /></label>`;
  section.innerHTML=`<h3>선물 모의매매 · 격리 증거금</h3>
  <div id="futures-account-settings" class="practice-settings">
    <label>시작 예수금<input id="futures-capital" type="number" min="1" value="10000" /></label>
    <button type="button" id="futures-reset">새 모의 계좌 만들기</button>
  </div>
  <div id="futures-order-settings" class="practice-settings">${numbers.slice(0,5).map(field).join('')}
    <label>허용 방향<select id="futures-direction"><option value="both">롱·숏</option><option value="long">롱만</option><option value="short">숏만</option></select></label>
  </div>
  <fieldset id="futures-exit-settings"><legend>포지션 자동 청산</legend><div class="practice-settings">${numbers.slice(5).map(field).join('')}</div>
    <p class="practice-note">평균 진입가 대비 가격 변화율입니다. 0은 해당 조건을 끕니다. 트레일링 활성 0은 진입 직후 활성화합니다. 수정한 청산 조건은 다음 포지션에 적용됩니다.</p></fieldset>
  <div class="practice-settings">
    <label>주문 유형<select id="futures-order-type"><option value="market">시장가</option><option value="limit">지정가</option></select></label>
    <label id="futures-limit-price-wrap" hidden>지정가<input id="futures-limit-price" type="number" min="0" step="any" /></label>
  </div>
  <div id="futures-order-actions" class="practice-settings"><button type="button" id="futures-long">롱 진입</button><button type="button" id="futures-short">숏 진입</button>
    <label class="futures-inline-close">수동 청산 비율 (%)<input id="futures-exit-pct" value="50" min="0.1" max="100" type="number" step="0.1" /></label>
    <button class="futures-inline-close" type="button" id="futures-partial">비율 청산</button><button class="futures-inline-close" type="button" id="futures-flat">전량 청산</button></div>
  <div class="practice-settings">
    <label>자동연습 (분)<input id="futures-duration" type="number" min="1" max="10080" value="60" /></label>
    <button type="button" id="futures-start">전략 자동연습 시작</button><button type="button" id="futures-stop">전략 자동연습 중지</button></div>
  <p class="practice-note">위에서 고른 전략과 시작 시점의 설정으로 자동 진입합니다. 수동 주문은 자동연습을 중지한 뒤 사용합니다. 모의 유지증거금 0.5% · 펀딩비 미포함.</p>
  <p id="futures-status" role="status"></p>
  <section id="futures-activity" aria-label="선물 거래 현황">
    <header class="futures-dock-header">
      <div class="futures-tabs" role="tablist" aria-label="선물 거래 현황">
        ${activityTabs.map(([id,label])=>`<button type="button" role="tab" id="futures-tab-${id}" aria-controls="futures-${id}" aria-selected="${id==='position'}" tabindex="${id==='position'?0:-1}">${label}${id==='position'||id==='open-orders'?` <span id="futures-count-${id}">0</span>`:''}</button>`).join('')}
      </div>
      <span id="futures-quote-status"></span>
    </header>
    <section id="futures-position" role="tabpanel" aria-labelledby="futures-tab-position">
      <div id="futures-position-empty">열린 포지션 없음</div>
      <div id="futures-position-details" hidden>
        <div class="practice-table-wrap" tabindex="0" aria-label="포지션 정보 및 주문">
          <table>
            <thead><tr><th scope="col">종목</th><th scope="col">수량 / 명목가</th><th scope="col">진입가</th>
              <th scope="col" title="현재 포지션의 실현손익과 모의 체결비용을 반영한 가격">손익분기</th>
              <th scope="col" id="futures-price-label">기준가</th><th scope="col">모의 청산가</th>
              <th scope="col">증거금률</th><th scope="col">증거금</th><th scope="col">미실현 손익 / ROE</th>
              <th scope="col">포지션 청산</th><th scope="col">방향 전환</th><th scope="col">포지션 TP/SL</th></tr></thead>
            <tbody><tr id="futures-position-row">
              <th scope="row" id="futures-position-symbol"><strong id="futures-position-ticker"></strong><small id="futures-position-side"></small></th>
              <td id="futures-position-size"><span id="futures-position-quantity"></span><small id="futures-position-notional"></small></td>
              <td id="futures-position-entry"></td><td id="futures-position-break-even"></td><td id="futures-position-price"></td>
              <td id="futures-position-liq"></td><td id="futures-position-risk"></td>
              <td id="futures-position-margin"><span id="futures-position-collateral"></span><small>격리</small></td>
              <td id="futures-position-pnl"><span id="futures-position-unrealized"></span><small id="futures-position-roe"></small></td>
              <td><div class="futures-position-close" role="group" aria-label="포지션 청산 주문">
                <select id="futures-position-close-type" aria-label="청산 주문 유형"><option value="market">시장가</option><option value="limit">지정가</option></select>
                <input id="futures-position-limit" type="number" inputmode="decimal" min="0" step="any" aria-label="청산 지정가" placeholder="가격" hidden />
                <label class="futures-close-percent">
                  <input id="futures-position-percent" type="number" inputmode="decimal" value="100" min="0.01" max="100" step="any" aria-label="청산 비율 (%)" /><span aria-hidden="true">%</span>
                </label>
                <button type="button" id="futures-position-close">청산</button>
              </div></td>
              <td><button type="button" id="futures-position-reverse" title="시장가로 전량 청산한 뒤 같은 수량을 반대 방향으로 진입">전환</button></td>
              <td><button type="button" id="futures-position-exit-edit" aria-expanded="false" aria-controls="futures-position-exits" aria-label="포지션 TP/SL 편집">
                <span id="futures-position-tp-summary">—</span><span aria-hidden="true"> / </span><span id="futures-position-sl-summary">—</span><small>편집</small>
              </button></td>
            </tr></tbody>
          </table>
        </div>
        <form id="futures-position-exits" class="futures-position-actions" aria-label="포지션 익절·손절" aria-describedby="futures-position-exit-note" hidden>
          <label>익절가 (TP)<input id="futures-position-takeProfit" type="number" inputmode="decimal" min="0" step="any" /></label>
          <label>손절가 (SL)<input id="futures-position-stopLoss" type="number" inputmode="decimal" min="0" step="any" /></label>
          <button type="submit" id="futures-position-exit-save">TP/SL 적용</button>
          <p class="practice-note" id="futures-position-exit-note">최근 체결가 기준 · 도달 시 전량 청산 · 비워두면 해제</p>
          <p class="practice-note" id="futures-position-exit-status" role="status"></p>
        </form>
      </div>
    </section>
    <section id="futures-open-orders" role="tabpanel" aria-labelledby="futures-tab-open-orders" hidden>
      <div class="practice-table-wrap" tabindex="0" aria-label="미체결 주문 상세"><table>
        <thead><tr><th scope="col">접수 시간</th><th scope="col">주문</th><th scope="col">지정가</th><th scope="col">증거금 / 청산 수량</th><th scope="col">취소</th></tr></thead>
        <tbody id="futures-orders"></tbody>
      </table></div>
    </section>
    <section id="futures-history" role="tabpanel" aria-labelledby="futures-tab-history" hidden>
      <div class="practice-table-wrap" tabindex="0" aria-label="최근 체결 내역"><table>
        <thead><tr><th scope="col">시간</th><th scope="col">체결 사유</th><th scope="col">방향</th><th scope="col">체결가</th><th scope="col">체결 수량</th><th scope="col">남은 포지션</th><th scope="col">수수료</th></tr></thead>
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
    settingsLabel.textContent='계좌 및 자동 청산 설정';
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
      throw Error('미체결 주문 증거금과 수수료를 포함해 주문 가능 예수금이 부족합니다.');
    }
  }
  const limitLabel=(order:LimitOrder)=>order.close?(order.target===1?'숏 청산':'롱 청산'):(order.target===1?'롱 진입':'숏 진입');
  const orderType=el<HTMLSelectElement>('order-type');
  orderType.onchange=()=>{
    const limit=orderType.value==='limit';
    el('limit-price-wrap').hidden=!limit;
    el('long').textContent=limit?'롱 지정가 주문':'롱 진입';
    el('short').textContent=limit?'숏 지정가 주문':'숏 진입';
  };

  function updateReview(book:Book) {
    review.setInternalTrades(book.fills,'선물 모의매매');
    positionLine?.remove();positionLine=null;
    const {quantity,averagePrice}=book.account.paper.position;
    if(quantity)positionLine=chart.addPositionLine({price:averagePrice,quantity:Math.abs(quantity),side:quantity>0?'long':'short',label:'모의 선물 진입가',pnlPrecision:2});
  }
  function cancelLimit(id:string,book:Book,orderId:string) {
    if(!book.orders.some(order=>order.id===orderId))return;
    book.orders=book.orders.filter(order=>order.id!==orderId);
    book.message='지정가 주문을 취소했습니다.';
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
        price:order.price,quantity,side:order.target===1?'buy':'sell',label:limitLabel(order)+' 지정가',
        onMove:price=>{
          const current=book.orders.find(item=>item.id===order.id);
          if(!current||symbol()!==id||chartLoading||chart.replay.active||!Number.isFinite(price)||price<=0)return false;
          if(current.price===price)return true;
          // A modified order must not fill against prices observed before the change.
          book.orders=[...book.orders.filter(item=>item.id!==current.id),{...current,price,placedAt:Date.now()}];
          book.message=`지정가를 ${format(price)}(으)로 변경했습니다.`;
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
        price,quantity,side:side===1?'buy':'sell',positionExit:kind,label:exitLabels[kind],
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
    book.exitMessage='최근 체결가 확인 중…';
    syncExitInputs(book,false);
    try{
      let reference=0;
      if(exitKinds.some(kind=>typeof patch[kind]==='number')){
        const snapshot=await feed.alertSnapshot(id,'1');
        const bar=snapshot.bars.at(-1);
        if(!canEdit())return false;
        if(!bar||Date.now()-bar.time>180_000)throw Error('최근 체결가를 확인할 수 없습니다.');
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
        return price===null?`${exitLabels[kind]} 해제`:`${exitLabels[kind]} ${format(price)}`;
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
    return number.toLocaleString('ko-KR',{minimumFractionDigits:digits,maximumFractionDigits:digits});
  }
  function renderValuations(id:string,book:Book) {
    const {position}=book.account;
    const {quantity,averagePrice}=book.account.paper.position;
    const quote=book.markQuote;
    const fresh=quote&&Date.now()-quote.time<=12_000;
    const price=quote?.price??(book.tradePrice||(chart.replay.active?0:chart.bars.at(-1)?.close)||0);
    const {wallet,equity,available,margin,unrealized,marginRatio,notional}=futuresMetrics(book.account,price||averagePrice);
    const liq=futuresLiquidationPrice(book.account);
    const rows=[['예수금',format(wallet)],['순자산',format(equity)],['주문 가능',format(Math.max(0,available-reserved(book)))],
      ['미체결 증거금·비용',format(reserved(book))],['사용 증거금',format(margin)],['미실현 손익',price?format(unrealized):'—'],
      ['실현 손익',format(book.account.paper.realizedPnl)]];
    el('metrics').replaceChildren(...rows.map(([label,n])=>{
      const item=document.createElement('div'),name=document.createElement('span'),amount=document.createElement('b');
      name.textContent=label!;amount.textContent=n!;item.append(name,amount);return item;
    }));
    el('quote-status').textContent=!position?'':fresh?`기준가 ${new Date(quote.time).toLocaleTimeString('ko-KR')}`:
      quote?'기준가 갱신 지연':price?'기준가 대기 중 · 최근 체결가 표시':'시세 대기 중';
    if(!position)return;
    const side=quantity>0?'long':'short';
    const ticker=id.slice(prefix.length),quoteAsset=ticker.endsWith('USDC')?'USDC':'USDT';
    const breakEven=futuresBreakEvenPrice(book.account);
    el('position-row').dataset.side=side;
    el('position-ticker').textContent=ticker;
    el('position-side').textContent=`${side==='long'?'롱':'숏'} ${position.leverage}× · 무기한`;
    el('position-quantity').textContent=`${format(Math.abs(quantity))} ${ticker.slice(0,-quoteAsset.length)}`;
    el('position-notional').textContent=price?`${signed(Math.sign(quantity)*notional,2)} ${quoteAsset}`:'—';
    el('position-entry').textContent=positionPrice(averagePrice);
    el('position-break-even').textContent=breakEven===null?'—':positionPrice(breakEven);
    el('price-label').textContent=quote||!price?'기준가':'최근 체결가';
    el('position-price').textContent=price?positionPrice(price):'—';
    el('position-liq').textContent=liq===null?'—':positionPrice(liq);
    el('position-risk').textContent=!price||marginRatio===null?'—':Number.isFinite(marginRatio)?`${(marginRatio*100).toFixed(2)}%`:'100% 초과';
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
      el<HTMLButtonElement>('position-reverse').textContent=qty>0?'숏 전환':'롱 전환';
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
    el('status').textContent=[book.run?`자동연습 중 · ${book.run.label} · ${book.run.resolution} · ${Math.max(0,Math.ceil((book.run.ends-Date.now())/minute))}분 남음`:'',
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
        for(const text of [new Date(order.placedAt).toLocaleString('ko-KR'),limitLabel(order),positionPrice(order.price),amount]){
          row.insertCell().textContent=text;
        }
        const cancel=document.createElement('button');
        cancel.type='button';cancel.textContent='취소';
        cancel.setAttribute('aria-label',`${limitLabel(order)} 지정가 ${format(order.price)} 취소`);
        cancel.onclick=()=>{
          cancelLimit(id,book,order.id);
          (pending.querySelector('button')??el('tab-open-orders')).focus();
        };
        row.insertCell().append(cancel);
      }
      if(!book.orders.length){
        const cell=pending.insertRow().insertCell();cell.colSpan=5;cell.textContent='미체결 주문 없음';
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
        const remaining=after?`${after>0?'롱':'숏'} ${format(Math.abs(after))}`:'0';
        for(const text of [new Date(fill.time).toLocaleString('ko-KR'),fillLabel(fill),
          fill.side==='buy'?'매수':'매도',positionPrice(fill.price),format(fill.quantity),remaining,format(fill.fee)]){
          row.insertCell().textContent=text;
        }
      }
      if(!book.fills.length){
        const cell=fills.insertRow().insertCell();cell.colSpan=7;cell.textContent='체결 내역 없음';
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
    }catch(error){book.message=`지정가 체결 실패 · ${error instanceof Error?error.message:String(error)}`;}
  }
  async function manual(action:ManualAction) {
    const id=symbol(),book=getBook(id);
    if(!tradingEnabled||!id.startsWith(prefix)||book.run||chart.replay.active)return;
    if(book.busy){
      book.message='시세 확인 중입니다. 잠시 후 다시 시도해주세요.';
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
      book.message='청산 비율은 0% 초과 100% 이하여야 합니다.';render();return;
    }
    if(limit!==undefined&&(!Number.isFinite(limit)||limit<=0)){
      book.message='0보다 큰 지정가를 입력해주세요.';render();input(target?'limit-price':'position-limit').focus();return;
    }
    book.busy=true;render();
    try{
      const plan=target||reverse?settings():book.settings;
      const snapshot=await feed.alertSnapshot(id,'1');
      const quote=snapshot.bars.at(-1);
      if(symbol()!==id||chart.replay.active)return;
      if(target===1&&plan.direction==='short'||target===-1&&plan.direction==='long')throw Error('허용 방향에 맞는 주문을 선택해주세요.');
      if(!quote||Date.now()-quote.time>180_000)throw Error('최근 1분봉 시세가 없습니다.');
      if(book.account.position||book.orders.length)processRisk(book,snapshot.bars,snapshot.requestedAt);
      book.tradePrice=quote.close;
      const time=Date.now();
      if(initialPosition&&!target&&!samePosition(book.account,initialPosition.openedAt,closingSide)){
        throw Error('시세 확인 중 포지션이 바뀌었습니다. 현재 포지션을 확인해주세요.');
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
        else book.message=order.close?'청산 지정가 주문을 접수했습니다.':'지정가 주문을 접수했습니다.';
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
    if(book.run||book.account.position||book.orders.length){book.message='새 계좌를 만들려면 미체결을 취소하고 포지션을 청산한 뒤 자동연습을 중지해주세요.';render();return;}
    if(book.fills.length&&!window.confirm('이 종목의 기존 모의매매 기록과 잔액을 초기화할까요?'))return;
    try{
      const capital=value('capital');
      if(capital<1)throw Error('시작 예수금은 1 이상이어야 합니다.');
      book.account=createFuturesAccount(capital);book.fills=[];book.message='모의 예수금을 설정했습니다.';
      save(id,book);
    }catch(error){book.message=String(error);}
    render(true);
  };
  el('start').onclick=()=>{
    const id=symbol(),book=getBook(id),resolution=chart.currentResolution;
    if(!tradingEnabled||book.run||chart.replay.active)return;
    try{
      if(book.orders.length)throw Error('미체결 지정가를 취소하거나 체결한 뒤 자동연습을 시작해주세요.');
      if(!resolution||!chart.bars.length)throw Error('선물 시세와 시간봉을 선택해주세요.');
      const duration=value('duration'),strategy=readStrategy(),plan=settings();
      if(!Number.isFinite(duration)||duration<1||duration>10080)throw Error('연습 시간은 1~10,080분이어야 합니다.');
      if(strategy.spec.kind==='macd-risk'){
        plan.stopLossPct=earliest(plan.stopLossPct,strategy.spec.stopLossPct);
        plan.takeProfitPct=earliest(plan.takeProfitPct,strategy.spec.takeProfitPct);
      }
      if(strategy.code===undefined)evaluateStrategy(chart.bars,strategy.spec);
      const startedAt=Date.now();
      const label=parent.closest('#practice-panel')?.querySelector<HTMLSelectElement>('#practice-strategy')?.selectedOptions[0]?.textContent??'선택한 전략';
      book.run={strategy,label,settings:plan,resolution,startedAt,firstOpen:Math.ceil(startedAt/minute)*minute,ends:startedAt+duration*minute,controller:new AbortController()};
      if(!book.account.position)book.lastMinute=Math.floor(startedAt/minute)*minute-1;
      book.message='시작 후 확정되는 새 신호부터 모의 체결합니다.';
      render();
      void poll(id,book);
    }catch(error){book.message=String(error);render();}
  };
  el('stop').onclick=()=>{stop(getBook(symbol()),'전략 주문 중지 · 열린 포지션의 가격 기반 자동청산은 유지됩니다.');render();};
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
        stop(book,'시세 갱신 간격이 길어 자동 진입을 중지했습니다. 열린 포지션은 최신 봉으로 확인합니다.');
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
        stop(book,'연습 시간이 끝났습니다. 열린 포지션의 자동청산은 유지됩니다.');
        changed=processRisk(book,lower.bars,cutoff)||changed;
      }
      if(changed||book.account.position){
        save(id,book);
        if(changed&&symbol()===id&&isPaperMode())review.showInternal();
      }
    }catch(error){
      if(run&&book.run!==run)return;
      book.message=`시세·전략 확인 실패: ${String(error)}`;
      if(run&&Date.now()-Math.max(run.startedAt,book.lastMinute)>5*minute)stop(book,'시세가 끊겨 자동연습을 중지했습니다.');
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
    if(event.active)for(const book of books.values())if(book.run)stop(book,'과거 재생을 시작해 자동연습을 중지했습니다.');
    if(tradingEnabled)render();
  });
  window.addEventListener('pagehide',()=>{clearInterval(timer);clearInterval(markTimer);for(const book of books.values())book.run?.controller.abort();});
  return {render,currentFills:()=>getBook(symbol()).fills,hideLine(){positionLine?.remove();positionLine=null;}};

}
