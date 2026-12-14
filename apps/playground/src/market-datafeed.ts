import type {Datafeed,SymbolSearchResult} from '@funnest/charts';
import {YahooDatafeed,type Snapshot} from './datafeeds/yahoo';
import {CryptoDatafeed} from './datafeeds/crypto';
import {BacktestFeed,type EngineResult} from './backtest-feed';
export const DEFAULT_MARKET_SYMBOLS = {stock:'AAPL',binance:'BINANCE:BTCUSDT','binance-perp':'BINANCE-PERP:BTCUSDT',hyperliquid:'HYPERLIQUID:BTC'} as const;
export function marketForSymbol(symbol:string):keyof typeof DEFAULT_MARKET_SYMBOLS {
 const prefix=symbol.includes(':')?symbol.split(':')[0]!.toLowerCase():'';
 if(prefix==='binance'||prefix==='binance-perp'||prefix==='hyperliquid')return prefix;
 return 'stock';
}
/** Stocks keep their existing unprefixed tickers; crypto carries its venue prefix. */
export class MarketDatafeed implements Datafeed {
 readonly backtest=new BacktestFeed();
 registerBacktest(result:EngineResult){return this.backtest.register(result);}
 readonly stock=new YahooDatafeed();readonly binance=new CryptoDatafeed({venue:'binance'});readonly binancePerp=new CryptoDatafeed({venue:'binance-perp'});readonly hyperliquid=new CryptoDatafeed({venue:'hyperliquid'});
 private readonly feeds={stock:this.stock,binance:this.binance,'binance-perp':this.binancePerp,hyperliquid:this.hyperliquid};
 onSnapshot:(snapshot:Snapshot)=>void=()=>{};onStatus:(status:string)=>void=()=>{};
 constructor(){for(const feed of Object.values(this.feeds)){feed.onSnapshot=(s:Snapshot)=>this.onSnapshot(s);feed.onStatus=s=>this.onStatus(s);}}
 private source(symbol:string):Datafeed{return symbol.startsWith('BACKTEST:')?this.backtest:this.feeds[marketForSymbol(symbol)];}
 alertSnapshot(symbol:string,resolution:string,extendedHours=false):Promise<Snapshot>{
   const market=marketForSymbol(symbol);
   return market==='stock'?this.stock.alertSnapshot(symbol,resolution,extendedHours):this.feeds[market].alertSnapshot(symbol,resolution);
 }
 resolveSymbol:Datafeed['resolveSymbol']=(symbol)=>this.source(symbol).resolveSymbol(symbol);
 getBars:Datafeed['getBars']=(symbol,resolution,request)=>this.source(symbol.symbol).getBars(symbol,resolution,request);
 subscribeBars:Datafeed['subscribeBars']=(symbol,resolution,onBar,onReset,onConnection)=>this.source(symbol.symbol).subscribeBars(symbol,resolution,onBar,onReset,onConnection);
 async searchSymbols(query:string):Promise<SymbolSearchResult[]>{return this.search(query);}
 async searchSymbolsProgressive(query:string,onPartial:(results:SymbolSearchResult[])=>void):Promise<SymbolSearchResult[]>{return this.search(query,onPartial);}
 private async search(query:string,onPartial?:(results:SymbolSearchResult[])=>void){
   const market=marketForSymbol(query.trim());
   const feeds=market==='stock'?Object.values(this.feeds):[this.feeds[market]];
   const results:SymbolSearchResult[]=[];
   await Promise.allSettled(feeds.map(async feed=>{const next=await feed.searchSymbols?.(query)??[];results.push(...next);onPartial?.([...results]);}));
   return results;
 }
}
