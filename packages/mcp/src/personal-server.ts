// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import {mkdir,readdir,writeFile,rename,unlink} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {bollinger,closedBars,macdHistogram,rsi,sma} from '../../../packages/core/src/index.js';
import {YahooDatafeed} from '../../../apps/playground/src/datafeeds/yahoo.js';
import {CryptoDatafeed} from '../../../apps/playground/src/datafeeds/crypto.js';
// @ts-expect-error The shared Vite proxy exports an untyped JS transport.
import {fetchMarket} from '../../../apps/playground/server/market-api.mjs';
import {positionRisk} from './position-risk.js';

const resolutions = ['1','3','5','15','30','60','240','1D','1W','1M'] as const;
const symbolSchema=z.string().trim().regex(/^(?:(?:BINANCE|HYPERLIQUID):[A-Za-z0-9][A-Za-z0-9._-]{0,31}|[A-Za-z0-9.^=_-]{1,32})$/);
const resolutionSchema=z.enum(resolutions);
const queryShape={symbol:symbolSchema,resolution:resolutionSchema.default('1D'),extendedHours:z.boolean().default(false)};
const transport:typeof fetch=async path=>{
  const result=await fetchMarket(String(path));
  return Response.json(result.body,{status:result.status});
};
const stock=new YahooDatafeed(transport);
const binance=new CryptoDatafeed({venue:'binance'},transport);
const hyperliquid=new CryptoDatafeed({venue:'hyperliquid'},transport);
const server=new McpServer({name:'candledock-local',version:'1.0.0'});
const reply=(result:unknown)=>({content:[{type:'text' as const,text:JSON.stringify(result)}]});
// The desktop apps read this folder: ~/Library/Application Support (macOS), %APPDATA% (Windows), ~/.local/share (other).
const appData=process.platform==='win32'?(process.env.APPDATA??join(homedir(),'AppData','Roaming')):process.platform==='darwin'?join(homedir(),'Library','Application Support'):(process.env.XDG_DATA_HOME??join(homedir(),'.local','share'));
const inbox=join(appData,'CandleDock','MCP Alerts');

async function market(input:z.output<z.ZodObject<typeof queryShape>>) {
  const feed=input.symbol.startsWith('BINANCE:')?binance:input.symbol.startsWith('HYPERLIQUID:')?hyperliquid:stock;
  const info=await feed.resolveSymbol(input.symbol);
  if (!info.supportedResolutions?.includes(input.resolution)) throw new Error('This symbol does not support that resolution.');
  if (input.extendedHours && (!info.extendedHoursAvailable || !/^\d+$/.test(input.resolution))) {
    throw new Error('Extended hours are available only for supported US stock intraday candles.');
  }
  const snapshot=await feed.alertSnapshot(info.symbol,input.resolution,input.extendedHours);
  return {info,snapshot};
}

server.registerTool('get_market_bars',{
  description:'Read CandleDock candles and most recent observed close. AAPL, 005930.KS, BINANCE:BTCUSDT, HYPERLIQUID:BTC. Provider data can be delayed. Daily/weekly/monthly stocks use regular hours.',
  inputSchema:{...queryShape,limit:z.number().int().min(1).max(500).default(30)},
  annotations:{readOnlyHint:true,openWorldHint:true}
},async ({limit,...query})=>{
  const {info,snapshot}=await market(query);
  const confirmed=closedBars(snapshot.bars,snapshot.resolution,snapshot.requestedAt,snapshot.session,info.timezone);
  return reply({symbol:info.symbol,venue:info.exchange,timezone:info.timezone,resolution:query.resolution,extendedHours:query.extendedHours,
    requestedAt:snapshot.requestedAt,latest:snapshot.bars.at(-1)??null,lastConfirmedTime:confirmed.at(-1)?.time??null,
    bars:snapshot.bars.slice(-limit)});
});

server.registerTool('get_chart_indicators',{
  description:'Calculate 20/50/100/200 SMA, RSI 14, Bollinger 20/2 and Funnest MACD 12/26/9 from confirmed candles. Null means insufficient data.',
  inputSchema:queryShape,annotations:{readOnlyHint:true,openWorldHint:true}
},async query=>{
  const {info,snapshot}=await market(query);
  const bars=closedBars(snapshot.bars,snapshot.resolution,snapshot.requestedAt,snapshot.session,info.timezone);
  const closes=bars.map(bar=>bar.close);
  const bb=bollinger(closes,20,2);
  return reply({symbol:info.symbol,venue:info.exchange,resolution:query.resolution,extendedHours:query.extendedHours,
    requestedAt:snapshot.requestedAt,lastConfirmed:bars.at(-1)??null,
    sma:Object.fromEntries([20,50,100,200].map(p=>[p,sma(closes,p).at(-1)??null])),
    rsi14:rsi(closes,14).at(-1)??null,
    bollinger20x2:{upper:bb.upper.at(-1)??null,middle:bb.middle.at(-1)??null,lower:bb.lower.at(-1)??null},
    macdHistogram:bars.length>=35?macdHistogram(bars).at(-1):null});
});

const positive=z.number().positive().max(1e12);
server.registerTool('calculate_position_risk',{
  description:'Calculate long or short reward:risk and risk-budget quantity from user-provided inputs. The caller supplies a consistent quote currency.',
  inputSchema:{side:z.enum(['long','short']),entry:positive,stop:positive,target:positive,account:positive,riskPercent:z.number().positive().max(100)},
  annotations:{readOnlyHint:true,openWorldHint:false}
},async input=>reply(positionRisk(input)));

const alertSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('price'),mode:z.enum(['touch','close']),price:positive}),
  z.object({kind:z.literal('macd'),mode:z.enum(['live','close']),fast:z.number().int().min(1).max(2000).default(12),
    slow:z.number().int().min(2).max(2000).default(26),signal:z.number().int().min(1).max(2000).default(9)}),
]);
server.registerTool('queue_telegram_alert',{
  description:'Queue a CandleDock Telegram alert for review in the Mac app. The user registers it from the Telegram panel. No Telegram message is sent by this tool.',
  inputSchema:{...queryShape,direction:z.enum(['up','down','both']).default('both'),condition:alertSchema},
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
},async ({condition,direction,...query})=>{
  if(condition.kind==='macd' && condition.fast>=condition.slow) throw new Error('Fast EMA must be smaller than slow EMA.');
  const {info}=await market(query);
  await mkdir(inbox,{recursive:true,mode:0o700});
  if((await readdir(inbox)).filter(x=>x.endsWith('.json')).length>=24) throw new Error('Review the pending alerts in the app first.');
  const id=randomUUID(), path=join(inbox,id);
  const rule={...query,symbol:info.symbol,id,enabled:true,direction,...condition};
  try {
    await writeFile(path+'.tmp',JSON.stringify(rule),{mode:0o600,flag:'wx'});
    await rename(path+'.tmp',path+'.json');
  } finally { await unlink(path+'.tmp').catch(()=>{}); }
  return reply({status:'pending_app_review',rule});
});
await server.connect(new StdioServerTransport());
