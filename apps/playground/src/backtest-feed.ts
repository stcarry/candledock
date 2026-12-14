import type {Bar,Datafeed,SymbolInfo} from '@funnest/charts';
export interface EngineResult {ticker:string;name?:string;currency?:string;chart_data:{date:string;open:number;high:number;low:number;close:number;volume?:number}[];trades?:unknown[];daily_data?:unknown[]}
export class BacktestFeed implements Datafeed {
 private runs=new Map<string,{info:SymbolInfo;bars:Bar[]}>();
 register(result:EngineResult){
  if(!Array.isArray(result.chart_data)||!result.chart_data.length||result.chart_data.length>100_000)throw Error('복기할 일봉 데이터가 없습니다.');
  const bars=result.chart_data.map(row=>({time:Date.parse(row.date+'T12:00:00Z'),open:row.open,high:row.high,low:row.low,close:row.close,volume:row.volume??0}));
  if(bars.some(b=>![b.time,b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.low>b.high||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)))throw Error('잘못된 백테스트 가격 데이터입니다.');
  bars.sort((a,b)=>a.time-b.time);if(bars.some((b,i)=>i>0&&b.time===bars[i-1]!.time))throw Error('백테스트 날짜가 중복됩니다.');
  const symbol=`BACKTEST:${result.ticker}:${crypto.randomUUID()}`;
  const info:SymbolInfo={symbol,name:`${result.name||result.ticker} · 백테스트`,exchange:'백테스트 · 엔진 원본 가격',timezone:'UTC',session:'24x7',pricePrecision:result.currency==='KRW'?0:4,tickSize:.0001,type:'stock',supportedResolutions:['1D']};
  this.runs.set(symbol,{info,bars});while(this.runs.size>12)this.runs.delete(this.runs.keys().next().value!);return symbol;
 }
 has(symbol:string){return this.runs.has(symbol);}
 async resolveSymbol(symbol:string){const data=this.runs.get(symbol);if(!data)throw Error('백테스트 전용 창에서 결과를 다시 보내주세요.');return data.info;}
 async getBars(info:SymbolInfo,resolution:string,request:{to:number}){if(resolution!=='1D')throw Error('이 백테스트 결과는 일봉입니다.');const run=this.runs.get(info.symbol);if(!run)throw Error('백테스트 결과가 없습니다.');return {bars:run.bars.filter(b=>b.time<=request.to),noMoreData:true};}
 subscribeBars:Datafeed['subscribeBars']=(_info,_resolution,_bar,_reset,connection)=>{connection?.({status:'disconnected'});return ()=>{};};
}
