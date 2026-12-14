import { msg } from './messages.js';
import type { Bar } from '../types.js';
import { createPaperAccount, executePaperOrder, type PaperAccount, type PaperFill, type TargetPosition } from './paper-engine.js';

export interface FuturesSettings {
  margin:number;
  longLeverage:number;
  shortLeverage:number;
  direction:'both'|'long'|'short';
  feeBps:number;
  slippageBps:number;
  stopLossPct:number;
  takeProfitPct:number;
  trailingPct:number;
  trailingActivationPct:number;
  partialTriggerPct:number;
  partialClosePct:number;
}
export const defaultFuturesSettings:Readonly<FuturesSettings> = {
  margin:100,longLeverage:3,shortLeverage:3,direction:'both',feeBps:5,slippageBps:2,
  stopLossPct:0,takeProfitPct:0,trailingPct:0,trailingActivationPct:0,partialTriggerPct:0,partialClosePct:50,
};
const maintenance=0.005;
export type FuturesPositionExit='takeProfit'|'stopLoss';
export type FuturesPositionExitPatch=Partial<Record<FuturesPositionExit,number|null>>;
const positionExitKinds:readonly FuturesPositionExit[]=['takeProfit','stopLoss'];
const exitDirection=(kind:FuturesPositionExit)=>kind==='takeProfit'?1:-1;

export interface FuturesAccount {
  paper:PaperAccount;
  position: {
    plan:FuturesSettings; leverage:number; openedAt:number; peak:number; partialDone:boolean;
    // Missing inherits the entry plan; null disables that fixed exit for this position.
    exits?: Partial<Record<FuturesPositionExit,{price:number; placedAt:number}|null>>;
  } | null;
}
interface TradeResult {account:FuturesAccount;fills:PaperFill[];error?:string}
export interface FuturesAction {target:TargetPosition;percent?:number;limit?:boolean}

export function createFuturesAccount(capital:number):FuturesAccount {
  return {paper:createPaperAccount(capital),position:null};
}
export function validateFuturesSettings(s:FuturesSettings):void {
  if(!Number.isFinite(s.margin)||s.margin<=0||![s.longLeverage,s.shortLeverage].every(x=>Number.isInteger(x)&&x>=1&&x<=125)
    ||!['both','long','short'].includes(s.direction)||![s.feeBps,s.slippageBps].every(x=>Number.isFinite(x)&&x>=0&&x<=500)
    ||![s.stopLossPct,s.takeProfitPct,s.trailingPct,s.trailingActivationPct,s.partialTriggerPct].every(x=>Number.isFinite(x)&&x>=0&&x<100)
    ||!Number.isFinite(s.partialClosePct)||s.partialClosePct<=0||s.partialClosePct>=100) {
    throw Error(msg('증거금은 양수, 롱·숏 배수는 1~125, 비용은 0~500bp, 가격 조건은 0 이상 100% 미만이어야 합니다. 분할 비율은 0% 초과 100% 미만입니다.','Margin must be positive, long/short leverage 1–125, costs 0–500 bp, and price conditions at least 0 and below 100%. Split ratios must be above 0% and below 100%.'));
  }
}
export function futuresMetrics(account:FuturesAccount,mark:number) {
  const {quantity,averagePrice}=account.paper.position;
  const wallet=account.paper.cash+quantity*averagePrice;
  const unrealized=quantity*(mark-averagePrice);
  const margin=account.position?Math.abs(quantity)*averagePrice/account.position.leverage:0;
  const equity=wallet+unrealized;
  const available=Math.max(0,Math.min(wallet,equity)-margin);
  const notional=Math.abs(quantity)*mark;
  const positionEquity=margin+unrealized;
  const marginRatio=margin?(positionEquity>0?maintenance*notional/positionEquity:Infinity):null;
  return {wallet,unrealized,margin,equity,available,notional,marginRatio};
}
/** Market reference where closing the remainder nets zero for this trade after modeled costs. */
export function futuresBreakEvenPrice(account:FuturesAccount):number|null {
  const position=account.position;
  const {quantity,averagePrice}=account.paper.position;
  if(!position||!quantity)return null;
  const side=Math.sign(quantity);
  const fee=position.plan.feeBps/10000;
  const slip=position.plan.slippageBps/10000;
  const price=(averagePrice-account.paper.openTradePnl/quantity)/((1-side*fee)*(1-side*slip));
  return Number.isFinite(price)&&price>0?price:null;
}
export function futuresLiquidationPrice(account:FuturesAccount):number|null {
  if(!account.position)return null;
  const {quantity,averagePrice}=account.paper.position;
  const side=Math.sign(quantity), {leverage,plan}=account.position;
  const exitCost=maintenance+plan.feeBps/10000+plan.slippageBps/10000;
  const price=averagePrice*(1-side/leverage)/(1-side*exitCost);
  return price>0?price:null;
}
function trade(account:FuturesAccount,side:1|-1,quantity:number,price:number,time:number,plan:FuturesSettings,leverage:number,reason:string):TradeResult {
  const result=executePaperOrder(account.paper,side===1?'buy':'sell',quantity,price,time,{...plan,leverage,allowShort:true,reason});
  if(!result.fill)return {account,fills:[],error:result.error??msg('모의 주문을 체결하지 못했습니다.','The simulated order could not be filled.')};
  const fill={...result.fill,id:'futures-'+result.fill.id};
  return {account:{paper:result.account,position:result.account.position.quantity?account.position:null},fills:[fill]};
}
function reduce(account:FuturesAccount,percent:number,price:number,time:number,reason:string,limit=false):TradeResult {
  const position=account.position;
  if(!position)return {account,fills:[]};
  const side=account.paper.position.quantity>0?1:-1;
  const quantity=Math.abs(account.paper.position.quantity)*(percent/100);
  const result=trade(account,side===1?-1:1,quantity,price,time,limit?{...position.plan,slippageBps:0}:position.plan,position.leverage,reason);
  if(reason!=='liquidation'||!result.fills.length)return result;
  const before=futuresMetrics(account,price);
  const after=futuresMetrics(result.account,price);
  const adjustment=Math.max(0,before.wallet-before.margin-after.wallet);
  if(adjustment) {
    result.account.paper.cash+=adjustment;
    result.account.paper.realizedPnl+=adjustment;
    result.fills[0]!.equityAfter+=adjustment;
  }
  return result;
}

export function reduceFuturesLimit(
  account:FuturesAccount,order:{target:1|-1;quantity:number;openedAt:number},price:number,time:number,
):TradeResult {
  const position=account.position;
  const quantity=account.paper.position.quantity;
  if(!position||position.openedAt!==order.openedAt||Math.sign(quantity)!==-order.target)return {account,fills:[]};
  if(!Number.isFinite(order.quantity)||order.quantity<=0)return {account,fills:[],error:msg('청산 수량을 확인해주세요.','Check the quantity to close.')};
  return trade(account,order.target,Math.min(order.quantity,Math.abs(quantity)),price,time,
    {...position.plan,slippageBps:0},position.leverage,'limit-exit');
}

export function reverseFuturesPosition(
  account:FuturesAccount,price:number,time:number,settings:FuturesSettings,reservedMargin=0,
):TradeResult {
  const quantity=account.paper.position.quantity;
  if(!account.position||!quantity)return {account,fills:[],error:msg('전환할 포지션이 없습니다.','There is no position to reverse.')};
  validateFuturesSettings(settings);
  const target=quantity>0?-1:1;
  const side=target===1?'long':'short';
  if(settings.direction!=='both'&&settings.direction!==side){
    return {account,fills:[],error:msg('주문 설정에서 반대 방향을 허용해주세요.','Allow the opposite direction in the order settings.')};
  }
  const closing=reduce(account,100,price,time,target===1?'reverse-long':'reverse-short');
  if(closing.error)return closing;
  const leverage=target===1?settings.longLeverage:settings.shortLeverage;
  const opening=trade(closing.account,target,Math.abs(quantity),price,time,settings,leverage,side+'-entry');
  const entry=opening.fills[0];
  if(!entry)return {account,fills:[],error:opening.error??msg('반대 포지션을 열지 못했습니다.','Could not open the opposite position.')};
  opening.account.position={plan:{...settings},leverage,openedAt:time,peak:entry.price,partialDone:false};
  if(futuresMetrics(opening.account,price).available+1e-8<reservedMargin){
    return {account,fills:[],error:msg('미체결 주문 증거금을 제외하면 반대 포지션에 필요한 예수금이 부족합니다.','After reserving margin for open orders, there is not enough cash for the opposite position.')};
  }
  return {account:opening.account,fills:[...closing.fills,entry]};
}

export function futuresOrder(account:FuturesAccount,action:FuturesAction,price:number,time:number,settings:FuturesSettings):TradeResult {
  const currentSide=Math.sign(account.paper.position.quantity);
  const {target}=action;
  if(target===0) {
    const percent=action.percent??100;
    if(!Number.isFinite(percent)||percent<=0||percent>100)return {account,fills:[],error:msg('청산 비율은 0% 초과 100% 이하여야 합니다.','The close ratio must be above 0% and at most 100%.')};
    return reduce(account,percent,price,time,percent===100?'exit':'partial-manual');
  }
  const adding=target===currentSide;
  if(adding&&!action.limit)return {account,fills:[]};
  validateFuturesSettings(settings);
  if(settings.direction===(target===1?'short':'long')&&action.limit)return {account,fills:[],error:msg('허용 방향에 맞는 주문을 선택해주세요.','Choose an order that matches the allowed direction.')};
  const leverage=target===1?settings.longLeverage:settings.shortLeverage;
  if(adding&&account.position?.leverage!==leverage)return {account,fills:[],error:msg('추가 진입은 현재 포지션과 같은 배수가 필요합니다.','Adding to a position requires the same leverage as the current position.')};
  const closing=adding?{account,fills:[]}:reduce(account,100,price,time,target===1?'reverse-long':'reverse-short',action.limit);
  if(closing.error)return closing;
  if(settings.direction===(target===1?'short':'long'))return closing;
  const executionSettings=action.limit?{...settings,slippageBps:0}:settings;
  const fillPrice=price*(1+target*executionSettings.slippageBps/10000);
  const quantity=settings.margin*leverage/fillPrice;
  const reason=target===1?'long-entry':'short-entry';
  const opening=trade(closing.account,target,quantity,price,time,executionSettings,leverage,action.limit?`limit-${reason}`:reason);
  if(opening.fills.length&&!adding) {
    opening.account.position={plan:{...settings},leverage,openedAt:time,peak:fillPrice,partialDone:false};
  }
  return {...opening,fills:[...closing.fills,...opening.fills]};
}

function fixedExitPrice(account:FuturesAccount,kind:FuturesPositionExit,time:number):number|null {
  const position=account.position;
  if(!position)return null;
  const override=position.exits?.[kind];
  if(override!==undefined)return override&&override.placedAt<=time?override.price:null;
  const percent=kind==='takeProfit'?position.plan.takeProfitPct:position.plan.stopLossPct;
  if(!percent)return null;
  const {quantity,averagePrice}=account.paper.position;
  return averagePrice*(1+Math.sign(quantity)*exitDirection(kind)*percent/100);
}

export function futuresPositionExitPrices(account:FuturesAccount):Record<FuturesPositionExit,number|null> {
  return {takeProfit:fixedExitPrice(account,'takeProfit',Infinity),stopLoss:fixedExitPrice(account,'stopLoss',Infinity)};
}

export function setFuturesPositionExits(
  account:FuturesAccount,patch:FuturesPositionExitPatch,referencePrice:number,time:number,
):FuturesAccount {
  const position=account.position;
  if(!position)throw Error(msg('설정할 포지션이 없습니다.','There is no position to configure.'));
  if(!Number.isFinite(time)||time<position.openedAt)throw Error(msg('설정 시간을 확인해주세요.','Check the configured time.'));
  const side=Math.sign(account.paper.position.quantity);
  const exits={...position.exits};
  let changed=false;
  for(const kind of positionExitKinds){
    const price=patch[kind];
    if(price===undefined||price===fixedExitPrice(account,kind,Infinity))continue;
    if(price!==null){
      if(!Number.isFinite(price)||price<=0)throw Error(msg('익절가·손절가는 0보다 커야 합니다.','Take-profit and stop-loss prices must be greater than 0.'));
      if(!Number.isFinite(referencePrice)||referencePrice<=0)throw Error(msg('최근 체결가를 확인할 수 없습니다.','The latest fill price is unavailable.'));
      const direction=side*exitDirection(kind);
      if(direction*(price-referencePrice)<=0){
        const label=kind==='takeProfit'?msg('익절가','Take-profit price'):msg('손절가','Stop-loss price');
        throw Error(msg(`${label}는 최근 체결가보다 ${direction>0?'높아야':'낮아야'} 합니다.`,`${label} must be ${direction>0?'above':'below'} the latest fill price.`));
      }
    }
    exits[kind]=price===null?null:{price,placedAt:time};
    changed=true;
  }
  return changed?{...account,position:{...position,exits}}:account;
}

function futuresBrackets(account:FuturesAccount,time=Infinity) {
  const position=account.position;
  if(!position)return {};
  const {plan}=position,{averagePrice,quantity}=account.paper.position;
  const side=quantity>0?1:-1;
  const liquidation=futuresLiquidationPrice(account);
  const stops:{price:number;reason:string}[]=[];
  const fixedStop=fixedExitPrice(account,'stopLoss',time);
  if(fixedStop!==null)stops.push({price:fixedStop,reason:'stop-loss'});
  if(plan.trailingPct&&side*(position.peak-averagePrice)>=averagePrice*plan.trailingActivationPct/100) {
    stops.push({price:position.peak*(1-side*plan.trailingPct/100),reason:'trailing-stop'});
  }
  if(liquidation!==null)stops.push({price:liquidation,reason:'liquidation'});
  const stop=stops.sort((a,b)=>side*(b.price-a.price))[0];
  const targets:{price:number;reason:string}[]=[];
  const fixedTarget=fixedExitPrice(account,'takeProfit',time);
  if(fixedTarget!==null)targets.push({price:fixedTarget,reason:'take-profit'});
  const target=targets.sort((a,b)=>side*(a.price-b.price))[0];
  return {stop,target};
}

export function futuresRisk(account:FuturesAccount,bar:Bar):TradeResult {
  const position=account.position;
  if(!position||bar.time<position.openedAt)return {account,fills:[]};
  const {plan}=position, {averagePrice,quantity}=account.paper.position;
  const side=quantity>0?1:-1;
  const adverse=side===1?bar.low:bar.high, favorable=side===1?bar.high:bar.low;
  const move=(percent:number)=>averagePrice*(1+side*percent/100);
  const stopHit=(price:number)=>side*(adverse-price)<=0;
  const profitHit=(price:number)=>side*(favorable-price)>=0;
  const through=(price:number)=>side*(bar.open-price)<=0;
  const liquidation=futuresLiquidationPrice(account);
  if(liquidation!==null&&through(liquidation))return reduce(account,100,bar.open,bar.time,'liquidation');
  const {stop,target}=futuresBrackets(account,bar.time);
  const opensBeyondTarget=target&&side*(bar.open-target.price)>=0;
  if(stop&&through(stop.price))return reduce(account,100,bar.open,bar.time,stop.reason);
  if(opensBeyondTarget)return reduce(account,100,bar.open,bar.time,target.reason);
  if(stop&&stopHit(stop.price))return reduce(account,100,stop.price,bar.time,stop.reason);
  const partial=plan.partialTriggerPct&&!position.partialDone?move(plan.partialTriggerPct):null;
  let result:TradeResult={account,fills:[]};
  if(partial!==null&&profitHit(partial)&&(!target||side*(target.price-partial)>0)){
    result=reduce(account,plan.partialClosePct,side*(bar.open-partial)>=0?bar.open:partial,bar.time,'partial-tp');
    if(result.account.position&&result.fills.length)result.account.position={...result.account.position,partialDone:true};
  }
  if(target&&profitHit(target.price)) {
    const close=reduce(result.account,100,target.price,bar.time,target.reason);
    return {...close,fills:[...result.fills,...close.fills]};
  }
  const active=result.account.position;
  if(active)result.account={...result.account,position:{...active,peak:side===1?Math.max(active.peak,favorable):Math.min(active.peak,favorable)}};
  return result;
}

/** Evaluate edited triggers against an observed trade price without reusing a forming candle's extremes. */
export function futuresPositionExitAtPrice(account:FuturesAccount,price:number,time:number):TradeResult {
  const side=Math.sign(account.paper.position.quantity);
  const exits=account.position?.exits;
  if(!exits||!Number.isFinite(price)||price<=0)return {account,fills:[]};
  for(const kind of positionExitKinds){
    const exit=exits[kind];
    if(exit&&exit.placedAt<=time&&side*exitDirection(kind)*(price-exit.price)>=0){
      return futuresRisk(account,{time,open:price,high:price,low:price,close:price});
    }
  }
  return {account,fills:[]};
}

export function stepFuturesMinute(
  account:FuturesAccount,bar:Bar,settings:FuturesSettings,signal?:FuturesAction,
):TradeResult {
  const openingRisk=futuresRisk(account,{...bar,high:bar.open,low:bar.open,close:bar.open});
  const order=signal?futuresOrder(openingRisk.account,signal,bar.open,bar.time,settings):null;
  const intrabar=futuresRisk(order?.account??openingRisk.account,bar);
  const error=order?.error??openingRisk.error??intrabar.error;
  return {account:intrabar.account,fills:[...openingRisk.fills,...(order?.fills??[]),...intrabar.fills],...(error?{error}:{})};
}

/** A resting limit can use a candle's extremes only if it was present at the open. */
export function futuresLimitPrice(order:{target:1|-1;price:number;placedAt:number},bar:Bar,observedAt:number):number|null {
  if(bar.time<order.placedAt||bar.time>observedAt)return null;
  const {target,price}=order;
  if(target*(bar.open-price)<=0)return bar.open;
  if(bar.time+60_000>observedAt)return null;
  return target*((target===1?bar.low:bar.high)-price)<=0?price:null;
}
