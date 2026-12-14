// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import {handleCryptoRequest} from './crypto-api.mjs';
// Fetch from the same fixed providers as the browser preview.
export async function fetchMarket(pathname) {
  if (!pathname.startsWith('/api/')) throw new Error('Unsupported market endpoint');
  const url = new URL(pathname,'http://localhost');
  if (url.pathname.startsWith('/api/crypto/')) return handleCryptoRequest(pathname);
  let path;
  if (url.pathname === '/api/history') {
    const symbol = (url.searchParams.get('symbol') ?? '').toUpperCase();
    if (!/^[A-Z0-9.^=_-]{1,32}$/.test(symbol)) throw new Error('Invalid ticker');
    const interval = url.searchParams.get('interval') ?? '1d';
    const ranges = {'1m':'7d','5m':'60d','15m':'60d','30m':'60d','60m':'2y','1d':'10y'};
    if (!Object.hasOwn(ranges,interval)) throw new Error('Unsupported interval');
    const extended = url.searchParams.get('extended') === '1' && interval !== '1d' && !/\.(KS|KQ)$/.test(symbol);
    path = `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${ranges[interval]}&includePrePost=${extended}`;
  } else if (url.pathname === '/api/search') {
    const q = (url.searchParams.get('q') ?? '').slice(0,80);
    path = `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0`;
  } else throw new Error('Unsupported market endpoint');
  const requestedAt = Date.now();
  const response = await fetch(`https://query2.finance.yahoo.com${path}`, {headers:{'User-Agent':'Mozilla/5.0','Accept':'application/json'}, signal:AbortSignal.timeout(20_000), cache:'no-store', redirect:'error'});
  if (!response.ok) throw new Error(`Yahoo 응답 ${response.status}`);
  return {status:200,body:{requestedAt,data:await response.json()}};
}
// Local-only, fixed Yahoo endpoints. No keys, stored credentials or arbitrary proxy URLs.
export function marketApi() {
  const middleware = async (req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-store');
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method !== 'GET') throw new Error('GET only');
      const origin = req.headers.origin;
      if (origin && !['http://127.0.0.1:4328', 'http://localhost:4328'].includes(origin)) throw new Error('Local origin required');
      if(url.pathname === '/api/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({app:'candledock'}));return;}
      if (!['/api/history','/api/search'].includes(url.pathname) && !url.pathname.startsWith('/api/crypto/')) return next();
      const result = await fetchMarket(req.url);
      res.statusCode=result.status;
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.end(JSON.stringify(result.body));
    } catch (error) {
      res.statusCode=502;res.setHeader('Content-Type','application/json; charset=utf-8');
      res.end(JSON.stringify({error:String(error.message ?? error)}));
    }
  };
  return {name:'local-market-api',configureServer(server){server.middlewares.use(middleware);},configurePreviewServer(server){server.middlewares.use(middleware);}};
}
