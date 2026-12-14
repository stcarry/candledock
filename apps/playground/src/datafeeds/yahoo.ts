import {annotateYahooSessions, supportsExtendedHours, type CurrentTradingPeriods, type HistoricalTradingPeriods} from './extended-hours';
import {aggregateThreeMinuteBars} from './three-minute';
import { aggregateCalendarBars, isCalendarResolution } from '@funnest/charts';
import type { Bar, BarsRequest, BarsResult, ConnectionState, Datafeed, SymbolInfo, SymbolSearchResult } from '@funnest/charts';
const INTERVALS:Record<string,string>={'1':'1m','3':'1m','5':'5m','15':'15m','30':'30m','60':'60m','1D':'1d','1W':'1d','1M':'1d'};
import {createT,getLang,intlLocale} from '../i18n';
const t=createT({
  ko:{unsupportedInterval:'지원하지 않는 주기입니다.',notFound:'시세를 찾지 못했습니다.',updated:'{symbol} · Yahoo 시세{ext} · {time} 갱신',withExtended:' · 프리·애프터 포함',refreshing:'{symbol} · 시세 갱신 중…'},
  en:{unsupportedInterval:'Unsupported timeframe.',notFound:'Could not find quotes.',updated:'{symbol} · Yahoo quotes{ext} · updated {time}',withExtended:' · incl. pre/after-hours',refreshing:'{symbol} · Refreshing quotes…'},
});
const TICKERS=[['AAPL','Apple'],['MSFT','Microsoft'],['NVDA','NVIDIA'],['TSLA','Tesla'],['SPY','S&P 500 ETF'],['QQQ','Nasdaq 100 ETF'],['005930.KS','삼성전자','Samsung Electronics'],['000660.KS','SK하이닉스','SK hynix'],['035420.KS','NAVER'],['035720.KS','카카오','Kakao'],['005380.KS','현대차','Hyundai Motor'],['247540.KQ','에코프로비엠','EcoPro BM']];
const tickerName=(ko:string,en?:string)=>getLang()==='en'&&en?en:ko;
interface YahooResult {
  timestamp?:number[]; indicators:{quote:{open:(number|null)[];high:(number|null)[];low:(number|null)[];close:(number|null)[];volume:(number|null)[]}[]};
  meta:{symbol:string;shortName?:string;longName?:string;exchangeName:string;exchangeTimezoneName:string;priceHint?:number;instrumentType?:string;regularMarketTime?:number;currency?:string;hasPrePostMarketData?:boolean;currentTradingPeriod?:CurrentTradingPeriods;tradingPeriods?:HistoricalTradingPeriods};
}
export interface RegularSession {start:number;end:number}
export interface Snapshot {regularSessions?:RegularSession[];symbol:string;resolution:string;bars:Bar[];requestedAt:number;timezone?:string;session?:{start:number;end:number};extendedHours?:boolean}
async function json<T>(fetcher:typeof fetch,url:string):Promise<T>{const r=await fetcher(url,{cache:'no-store'});const d=await r.json();if(!r.ok)throw new Error(d.error??`HTTP ${r.status}`);return d as T;}
function info(symbol:string,name=symbol,meta?:YahooResult['meta']):SymbolInfo {
  const kr=/\.(KS|KQ)$/.test(symbol);
  const extendedHoursAvailable = meta?.hasPrePostMarketData === true &&
    meta.currency === 'USD' && meta.exchangeTimezoneName === 'America/New_York' &&
    (meta.instrumentType === 'EQUITY' || meta.instrumentType === 'ETF');
  return {symbol,name,extendedHoursAvailable,exchange:meta?.exchangeName??(kr?'KRX':'Yahoo'),timezone:meta?.exchangeTimezoneName??(kr?'Asia/Seoul':'America/New_York'),session:kr?'0900-1530':'0930-1600',pricePrecision:kr?0:(meta?.priceHint??2),tickSize:kr?1:.01,type:meta?.instrumentType==='ETF'?'etf':'stock',country:kr?'KR':'US',supportedResolutions:Object.keys(INTERVALS)};
}
export class YahooDatafeed implements Datafeed {
  onSnapshot:(s:Snapshot)=>void=()=>{};
  onStatus:(s:string)=>void=()=>{};
  private snapshots=new Map<string,Snapshot>();
  private active=new Map<string,number>();
  extendedHours = false;
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}
  private key(symbol:string,res:string,extended:boolean){return `${symbol}|${res}|${extended}`;}
  private async history(symbol:string,resolution:string,extendedHours=false) {
    const interval=INTERVALS[resolution];if(!interval)throw new Error(t('unsupportedInterval'));
    const extended = extendedHours && interval !== '1d';
    const {data,requestedAt}=await json<{data:{chart:{result:YahooResult[]|null;error?:{description:string}}};requestedAt:number}>(this.fetcher,`/api/history?symbol=${encodeURIComponent(symbol)}&interval=${interval}${extended ? '&extended=1' : ''}`);
    const r=data.chart.result?.[0];if(!r)throw new Error(data.chart.error?.description??t('notFound'));
    const q=r.indicators.quote[0]!;
    const dailyOrIntraday=(r.timestamp??[]).flatMap((t,i)=>{
      const [open,high,low,close]=[q.open[i],q.high[i],q.low[i],q.close[i]];
      return [open,high,low,close].every(v=>typeof v==='number'&&Number.isFinite(v))?[{time:t*1000,open:open!,high:high!,low:low!,close:close!,volume:q.volume[i]??0}]:[];
    });
    const timezone=info(symbol,symbol,r.meta).timezone;
    const intraday = resolution === '3' ? aggregateThreeMinuteBars(dailyOrIntraday) : dailyOrIntraday;
    const bars = isCalendarResolution(resolution)
      ? aggregateCalendarBars(dailyOrIntraday,resolution,timezone)
      : extended || resolution === '3'
        ? annotateYahooSessions(intraday,resolution,r.meta.tradingPeriods,r.meta.currentTradingPeriod)
        : intraday;
    const regular=r.meta.currentTradingPeriod?.regular;
    const historical=r.meta.tradingPeriods;
    const regularPeriods=Array.isArray(historical)?historical:historical?.regular;
    const regularSessions=[...(regularPeriods?.flat()??[]),...(regular?[regular]:[])]
      .map(({start,end})=>({start:start*1000,end:end*1000}))
      .filter(({start,end})=>Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&end>start);
    const snapshot:Snapshot={symbol,resolution,bars,requestedAt,timezone,extendedHours:extended,regularSessions,...(regular?{session:{start:regular.start*1000,end:regular.end*1000}}:{})};
    this.snapshots.set(this.key(symbol,resolution,extended),snapshot);
    this.onStatus(t('updated',{symbol,ext:extended?t('withExtended'):'',time:new Date(requestedAt).toLocaleTimeString(intlLocale())}));
    if(this.active.has(this.key(symbol,resolution,extended)))this.onSnapshot(snapshot);
    return {snapshot,meta:r.meta};
  }
  async resolveSymbol(input:string):Promise<SymbolInfo>{
    const symbol=input.trim().toUpperCase();
    const {meta}=await this.history(symbol,'1D');return info(symbol,meta.longName??meta.shortName??symbol,meta);
  }
  async alertSnapshot(symbol: string, resolution: string, extendedHours=false) {
    return (await this.history(symbol,resolution,extendedHours)).snapshot;
  }

  async getBars(symbol:SymbolInfo,resolution:string,request:BarsRequest):Promise<BarsResult>{
    const {snapshot}=await this.history(symbol.symbol,resolution,this.extendedHours&&supportsExtendedHours(symbol,resolution));
    // Fetch the entire provider window so SMA 365 has its warmup even on the first screen.
    return {bars:snapshot.bars.filter(b=>b.time<=request.to),noMoreData:true};
  }
  subscribeBars(symbol:SymbolInfo,resolution:string,_onBar:(bar:Bar)=>void,onResetCache?:()=>void,onConnection?:(s:ConnectionState)=>void){
    const key=this.key(symbol.symbol,resolution,this.extendedHours&&supportsExtendedHours(symbol,resolution));this.active.set(key,(this.active.get(key)??0)+1);
    const cached=this.snapshots.get(key);if(cached)this.onSnapshot(cached);
    onConnection?.({status:'connected'});
    const timer=setInterval(()=>{this.onStatus(t('refreshing',{symbol:symbol.symbol}));onResetCache?.();},60_000);
    return ()=>{clearInterval(timer);const count=(this.active.get(key)??1)-1;if(count)this.active.set(key,count);else this.active.delete(key);};
  }
  async searchSymbols(query:string):Promise<SymbolSearchResult[]>{
    const q=query.trim().toLowerCase();
    const local=TICKERS.filter(([s,n,e])=>!q||s!.toLowerCase().includes(q)||n!.toLowerCase().includes(q)||!!e&&e.toLowerCase().includes(q)).map(([s,n,e])=>info(s!,tickerName(n!,e)));
    if(!q)return local;
    try {
      const {data}=await json<{data:{quotes:{symbol:string;shortname?:string;longname?:string;quoteType?:string;exchDisp?:string}[]}}>(this.fetcher,`/api/search?q=${encodeURIComponent(query)}`);
      const found=data.quotes.filter(x=>['EQUITY','ETF'].includes(x.quoteType??'')).map(x=>info(x.symbol,x.longname??x.shortname??x.symbol));
      return [...new Map([...local,...found].map(x=>[x.symbol,x])).values()];
    }catch{return local;}
  }
}
