import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleCryptoRequest } from './crypto-api.mjs';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('public crypto proxy rejects unknown venues, routes and malformed symbols', async () => {
  globalThis.fetch = () => { throw new Error('Invalid request reached network'); };
  for (const path of ['/api/crypto/orders?venue=binance', '/api/crypto/history?venue=other&symbol=BTC', '/api/crypto/history?venue=binance&symbol=BTC%2FUSDT', 'https://example.com/api/crypto/meta?venue=binance', '/api/crypto/history?venue=hyperliquid&symbol=BTC&resolution=1W']) {
    assert.equal((await handleCryptoRequest(path)).status, 400);
  }
});

test('Binance public history uses only the fixed spot kline endpoint and full 1000-bar window', async () => {
  let seen;
  globalThis.fetch = async (url, options) => { seen = { url: String(url), options }; return Response.json([[1, '1', '2', '1', '2', '3']]); };
  const result = await handleCryptoRequest('/api/crypto/history?venue=binance&symbol=btcusdt&resolution=240');
  assert.equal(result.status, 200);
  assert.ok(result.body.requestedAt > 0);
  assert.equal(new URL(seen.url).origin, 'https://api.binance.com');
  assert.equal(new URL(seen.url).pathname, '/api/v3/klines');
  assert.equal(new URL(seen.url).searchParams.get('symbol'), 'BTCUSDT');
  assert.equal(new URL(seen.url).searchParams.get('interval'), '4h');
  assert.equal(new URL(seen.url).searchParams.get('limit'), '1000');
});

test('Hyperliquid history fixes the public info POST body and caps the recent window at 5000 bars', async () => {
  let seen;
  globalThis.fetch = async (url, options) => { seen = { url: String(url), options }; return Response.json([]); };
  const result = await handleCryptoRequest('/api/crypto/history?venue=hyperliquid&symbol=kPEPE&resolution=1');
  assert.equal(result.status, 200);
  assert.equal(seen.url, 'https://api.hyperliquid.xyz/info');
  assert.equal(seen.options.method, 'POST');
  const body = JSON.parse(seen.options.body);
  assert.equal(body.type, 'candleSnapshot');
  assert.equal(body.req.coin, 'kPEPE');
  assert.equal(body.req.interval, '1m');
  assert.equal(Math.floor(body.req.endTime / 60_000) - body.req.startTime / 60_000 + 1, 5000);
});

test('metadata routes cannot select account or trading endpoints', async () => {
  const seen = [];
  globalThis.fetch = async (url, options) => { seen.push({ url: String(url), options }); return Response.json([]); };
  await handleCryptoRequest('/api/crypto/meta?venue=binance');
  await handleCryptoRequest('/api/crypto/meta?venue=hyperliquid');
  assert.equal(new URL(seen[0].url).pathname, '/api/v3/exchangeInfo');
  assert.deepEqual(JSON.parse(seen[1].options.body), { type: 'metaAndAssetCtxs' });
});

test('upstream failures have no successful data envelope', async () => {
  globalThis.fetch = async () => Response.json({ msg: 'rate limited' }, { status: 429 });
  const result = await handleCryptoRequest('/api/crypto/meta?venue=binance');
  assert.equal(result.status, 502);
  assert.equal(result.body.data, undefined);
  assert.match(result.body.error, /429/);
});

test('Binance history accepts only paired time bounds covering up to 1000 candles', async () => {
  let seen;
  globalThis.fetch = async (url) => { seen = url; return Response.json([]); };
  const base = '/api/crypto/history?venue=binance&symbol=BTCUSDT&resolution=1';
  assert.equal((await handleCryptoRequest(base + '&startTime=60000&endTime=60059999')).status, 200);
  assert.equal(seen.searchParams.get('startTime'), '60000');
  assert.equal(seen.searchParams.get('endTime'), '60059999');
  for (const query of ['&startTime=60000', '&startTime=-60000&endTime=69999', '&startTime=60000&endTime=60060000']) {
    assert.equal((await handleCryptoRequest(base + query)).status, 400);
  }
  assert.equal((await handleCryptoRequest(base.replace('binance', 'hyperliquid') + '&startTime=60000&endTime=69999')).status, 400);
});

test('Binance perpetual candles and metadata use the public USD-M endpoints', async () => {
  const seen = [];
  globalThis.fetch = async (url, options) => { seen.push([url,options]); return Response.json([]); };
  assert.equal((await handleCryptoRequest('/api/crypto/meta?venue=binance-perp')).status, 200);
  assert.equal((await handleCryptoRequest('/api/crypto/history?venue=binance-perp&symbol=btcusdt&resolution=1M')).status, 200);
  assert.equal(String(seen[0][0]), 'https://fapi.binance.com/fapi/v1/exchangeInfo');
  const [url, options] = seen[1];
  assert.equal(url.origin + url.pathname, 'https://fapi.binance.com/fapi/v1/klines');
  assert.deepEqual(Object.fromEntries(url.searchParams), {symbol:'BTCUSDT',interval:'1M',limit:'1000'});
  assert.equal(options.method, undefined);
  const history='/api/crypto/history?venue=binance-perp&symbol=BTCUSDT&resolution=1';
  assert.equal((await handleCryptoRequest(history+'&startTime=60000&endTime=60059999')).status,200);
  assert.equal(seen[2][0].host,'fapi.binance.com');
  assert.equal(seen[2][0].searchParams.get('startTime'),'60000');
  assert.equal(seen[2][0].searchParams.get('endTime'),'60059999');
  assert.equal((await handleCryptoRequest(history+'&startTime=60000&endTime=60060000')).status,400);
  assert.equal((await handleCryptoRequest('/api/crypto/order?venue=binance-perp')).status, 400);
});

test('Binance perpetual mark prices use only the public symbol-specific premium index', async () => {
  const quote = { symbol: 'BTCUSDT', markPrice: '100.25', time: Date.now() };
  const seen = [];
  globalThis.fetch = async (url, options) => { seen.push([String(url), options.method]); return Response.json(quote); };
  const path = '/api/crypto/mark?venue=binance-perp&symbol=btcusdt';
  assert.deepEqual((await handleCryptoRequest(path)).body.data, quote);
  assert.deepEqual(seen, [['https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT', undefined]]);
  for (const invalid of [
    path.replace('binance-perp', 'binance'), path.replace('&symbol=btcusdt', ''),
    path + '&symbol=ETHUSDT', path + '&resolution=1', path.replace('btcusdt', 'BTC%2FUSDT'),
  ]) {
    assert.equal((await handleCryptoRequest(invalid)).status, 400);
  }
  assert.equal(seen.length, 1);
});
