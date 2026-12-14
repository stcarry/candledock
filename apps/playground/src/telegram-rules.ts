import {closedBars, macdHistogram} from '@funnest/charts';
import type {Snapshot} from './datafeeds/yahoo';
import {createT} from './i18n';

// Alert labels end up in Telegram messages and the in-app list, so they follow the app language.
const t = createT({
  ko: {
    priceReached: '가격 도달 {price}',
    closeUp: '종가 {price} 상향 돌파',
    closeDown: '종가 {price} 하향 돌파',
    modeClose: '봉 마감',
    modeLive: '봉 진행 중',
  },
  en: {
    priceReached: 'Price reached {price}',
    closeUp: 'Close broke above {price}',
    closeDown: 'Close broke below {price}',
    modeClose: 'Candle close',
    modeLive: 'Candle in progress',
  },
});

interface RuleBase {
  id: string;
  symbol: string;
  resolution: string;
  enabled: boolean;
  extendedHours?: boolean;
  direction: 'both' | 'up' | 'down';
}
export type Rule = RuleBase & (
  | {kind:'price'; mode:'touch'|'close'; price:number}
  | {kind:'macd'; mode:'live'|'close'; fast:number; slow:number; signal:number}
);
type Direction = 'up'|'down';
interface AlertEvent {time:number; direction:Direction; price:number; label:string}

const cross = (before:number, after:number, level:number):Direction|undefined => {
  if (before < level && after >= level) return 'up';
  if (before > level && after <= level) return 'down';
  return undefined;
};
const macdCross = (hist:Float64Array, i:number):Direction|undefined => {
  if (hist[i-1]! <= 0 && hist[i]! > 0) return 'up';
  if (hist[i-1]! >= 0 && hist[i]! < 0) return 'down';
  return undefined;
};
const confirmed = (s:Snapshot) => closedBars(s.bars,s.resolution,s.requestedAt,s.session,s.timezone);

export function evaluateAlert(rule:Rule, previous:Snapshot|undefined, current:Snapshot):AlertEvent[] {
  if (!previous || !previous.bars.length || current.requestedAt <= previous.requestedAt) return [];
  const events:AlertEvent[] = [];
  const add = (direction:Direction|undefined, time:number, price:number, label:string) => {
    if (direction && (rule.direction==='both' || rule.direction===direction)) events.push({direction,time,price,label});
  };
  if (rule.kind==='price' && rule.mode==='touch') {
    let last = previous.bars.at(-1)!;
    for (const bar of current.bars) {
      if (bar.time < last.time) continue;
      const same = bar.time === last.time;
      const contains = bar.low <= rule.price && bar.high >= rule.price;
      const up = contains && (same ? last.high < rule.price : bar.open <= rule.price);
      const down = contains && (same ? last.low > rule.price : bar.open >= rule.price);
      const crossed = contains && same ? cross(last.close,bar.close,rule.price) : undefined;
      if (up || crossed==='up') add('up',bar.time,rule.price,t('priceReached',{price:rule.price}));
      if ((down || crossed==='down') && !(up && down && rule.direction==='both')) add('down',bar.time,rule.price,t('priceReached',{price:rule.price}));
      last = bar;
    }
    return events;
  }
  const bars = rule.mode==='close' ? confirmed(current) : current.bars;
  const prior = rule.mode==='close' ? confirmed(previous) : previous.bars;
  const lastTime = prior.at(-1)?.time ?? -Infinity;
  if (rule.kind==='price') {
    for (let i=1;i<bars.length;i++) {
      const bar=bars[i]!;
      if (bar.time <= lastTime) continue;
      const direction=cross(bars[i-1]!.close,bar.close,rule.price);
      add(direction,bar.time,bar.close,t(direction==='up'?'closeUp':'closeDown',{price:rule.price}));
    }
    return events;
  }
  const hist=macdHistogram(bars,rule.fast,rule.slow,rule.signal);
  const oldHist=rule.mode==='live' ? macdHistogram(prior,rule.fast,rule.slow,rule.signal) : undefined;
  for (let i=1;i<bars.length;i++) {
    const bar=bars[i]!;
    if (bar.time<lastTime || (rule.mode==='close' && bar.time===lastTime)) continue;
    const direction=macdCross(hist,i);
    if (bar.time===lastTime && oldHist && direction===macdCross(oldHist,prior.length-1)) continue;
    add(direction,bar.time,bar.close,`MACD ${rule.fast}/${rule.slow}/${rule.signal} · ${direction==='up'?'BUY / LONG (MacdLE)':'SELL / SHORT (MacdSE)'} · ${t(rule.mode==='close'?'modeClose':'modeLive')}`);
  }
  return events;
}

// The app validates locally queued files before presenting them for registration.
export function isQueuedAlert(value:unknown):value is Rule {
  if (!value || typeof value!=='object') return false;
  const r=value as Record<string,unknown>;
  const integer=(n:unknown,min:number):n is number=>typeof n==='number' && Number.isInteger(n) && n>=min && n<=2000;
  if (typeof r.id!=='string' || !/^[a-f0-9-]{36}$/i.test(r.id) ||
      typeof r.symbol!=='string' || !/^(?:(?:BINANCE|HYPERLIQUID):[A-Za-z0-9][A-Za-z0-9._-]{0,31}|[A-Za-z0-9.^=_-]{1,32})$/.test(r.symbol) ||
      typeof r.resolution!=='string' || !['1','3','5','15','30','60','240','1D','1W','1M'].includes(r.resolution) ||
      !['up','down','both'].includes(String(r.direction)) || typeof r.extendedHours!=='boolean') return false;
  if (r.extendedHours && (!/^\d+$/.test(r.resolution) || r.symbol.includes(':') || /\.(KS|KQ)$/.test(r.symbol))) return false;
  if (r.kind==='price') return (r.mode==='touch'||r.mode==='close') && typeof r.price==='number' && Number.isFinite(r.price) && r.price>0;
  return r.kind==='macd' && (r.mode==='live'||r.mode==='close') && integer(r.fast,1) &&
    integer(r.slow,2) && r.fast<r.slow && integer(r.signal,1);
}
