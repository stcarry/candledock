// Read-only public market data. Callers can select a venue, never an upstream URL,
// API method or request body. Binance: spot and USD-M perpetuals; Hyperliquid: native perpetual universe.
const BINANCE_PERP_CALENDAR = { '1W': '1w', '1M': '1M' };
const INTERVALS = { '1': ['1m', 60_000], '3': ['3m', 180_000], '5': ['5m', 300_000], '15': ['15m', 900_000], '30': ['30m', 1_800_000], '60': ['1h', 3_600_000], '240': ['4h', 14_400_000], '1D': ['1d', 86_400_000] };

export async function handleCryptoRequest(path) {
  let url;
  let venue;
  let interval;
  let duration;
  let symbol;
  let bounds;
  let history;
  let mark;
  try {
    if (typeof path !== 'string' || !path.startsWith('/api/crypto/') || path.includes('#')) throw new Error('Invalid crypto request');
    url = new URL(path, 'http://localhost');
    if (!['/api/crypto/meta', '/api/crypto/history', '/api/crypto/mark'].includes(url.pathname)) throw new Error('Unsupported crypto endpoint');
    history = url.pathname.endsWith('/history');
    mark = url.pathname.endsWith('/mark');
    const allowed = history ? ['venue', 'symbol', 'resolution', 'startTime', 'endTime'] : mark ? ['venue', 'symbol'] : ['venue'];
    for (const key of url.searchParams.keys()) if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) throw new Error('Invalid crypto parameter');
    venue = url.searchParams.get('venue');
    if (!['binance', 'binance-perp', 'hyperliquid'].includes(venue)) throw new Error('Unsupported crypto venue');
    if (mark && venue !== 'binance-perp') throw new Error('Unsupported mark price venue');
    if (history || mark) {
      symbol = url.searchParams.get('symbol') ?? '';
      if (venue !== 'hyperliquid') symbol = symbol.toUpperCase();
      if (!(venue !== 'hyperliquid' ? /^[A-Z0-9]{1,32}$/ : /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/).test(symbol)) throw new Error('Invalid crypto symbol');
    }
    if (history) {
      const resolution = url.searchParams.get('resolution') ?? '1D';
      if (Object.hasOwn(INTERVALS, resolution)) [interval, duration] = INTERVALS[resolution];
      else if (venue === 'binance-perp' && Object.hasOwn(BINANCE_PERP_CALENDAR, resolution)) {
        interval = BINANCE_PERP_CALENDAR[resolution];
        duration = resolution === '1W' ? 604_800_000 : 2_592_000_000;
      }
      else throw new Error('Unsupported crypto resolution');
      const start = url.searchParams.get('startTime'), end = url.searchParams.get('endTime');
      if (start !== null || end !== null) {
        const first = Number(start), last = Number(end);
        if (venue === 'hyperliquid' || !/^\d{1,15}$/.test(start ?? '') || !/^\d{1,15}$/.test(end ?? '')
          || last <= first || last - first >= 1000 * duration) throw new Error('Invalid crypto time bounds');
        bounds = { startTime: start, endTime: end };
      }
    }
  } catch (error) { return { status: 400, body: { error: error.message ?? String(error) } }; }

  try {
    const requestedAt = Date.now();
    const options = { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000), cache: 'no-store', redirect: 'error' };
    let endpoint;
    if (venue !== 'hyperliquid') {
      const perp = venue === 'binance-perp';
      const base = perp ? 'https://fapi.binance.com/fapi/v1' : 'https://api.binance.com/api/v3';
      endpoint = new URL(base + (history ? '/klines' : mark ? '/premiumIndex' : '/exchangeInfo'));
      if (mark) endpoint.searchParams.set('symbol', symbol);
      else if (history) endpoint.search = new URLSearchParams({ symbol, interval, limit: '1000', ...bounds }).toString();
      else if (!perp) endpoint.search = new URLSearchParams({ permissions: 'SPOT', showPermissionSets: 'false' }).toString();
    } else {
      endpoint = new URL('https://api.hyperliquid.xyz/info');
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      // Align the start to a candle boundary so the forming candle is included
      // without asking for more than the provider's latest 5000 candles.
      const body = url.pathname.endsWith('/meta') ? { type: 'metaAndAssetCtxs' } : { type: 'candleSnapshot', req: { coin: symbol, interval, startTime: Math.max(0, Math.floor(requestedAt / duration) * duration - 4999 * duration), endTime: requestedAt } };
      options.body = JSON.stringify(body);
    }
    const response = await fetch(endpoint, options);
    if (!response.ok) throw new Error(`${venue === 'hyperliquid' ? 'Hyperliquid' : venue === 'binance-perp' ? 'Binance 무기한선물' : 'Binance'} 응답 ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== 'object' || (!Array.isArray(data) && (data.error || typeof data.code === 'number' && data.code < 0))) throw new Error('Invalid crypto upstream response');
    return { status: 200, body: { requestedAt, data } };
  } catch (error) { return { status: 502, body: { error: error.message ?? String(error) } }; }
}
