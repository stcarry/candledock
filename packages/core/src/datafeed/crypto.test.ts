import { afterEach, describe, expect, it, vi } from 'vitest';
import { CryptoDatafeed } from '../../../../apps/playground/src/datafeeds/crypto';

const binanceMeta = { symbols: [
  { symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT', isSpotTradingAllowed: true, filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01000000' }, { filterType: 'LOT_SIZE', stepSize: '0.00001000' }] },
  { symbol: 'ETHUSDT', status: 'TRADING', baseAsset: 'ETH', quoteAsset: 'USDT', isSpotTradingAllowed: true, filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00100000' }] },
  { symbol: 'OLDUSDT', status: 'BREAK', baseAsset: 'OLD', quoteAsset: 'USDT', filters: [] },
] };
const hlMeta = [{ universe: [{ name: 'BTC', szDecimals: 5 }, { name: 'kPEPE', szDecimals: 0 }, { name: 'OLD', szDecimals: 2, isDelisted: true }] }, [{ markPx: '65000', prevDayPx: '64000' }, { markPx: '0.01234', prevDayPx: '0.012' }, {}]];
const klines = Array.from({ length: 400 }, (_, i) => [1_700_000_000_000 + i * 60_000, '100', '110', '90', '105', '12', 1_700_000_059_999 + i * 60_000, '1260', 5, '6', '630', '0']);

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function response(data: unknown, requestedAt = Date.now()) {
  return Response.json({ data, requestedAt });
}

describe('local public crypto datafeeds', () => {
  it('resolves active spot symbols and shares a cached catalog with search', async () => {
    const fetcher = vi.fn(async () => response(binanceMeta));
    vi.stubGlobal('fetch', fetcher);
    const feed = new CryptoDatafeed({ venue: 'binance' });
    const symbol = await feed.resolveSymbol('binance:btcusdt');
    expect(symbol).toMatchObject({ symbol: 'BINANCE:BTCUSDT', name: 'BTC / USDT', exchange: 'Binance', type: 'crypto', timezone: 'UTC', session: '24x7', pricePrecision: 2, tickSize: 0.01, volumePrecision: 5 });
    expect(symbol.supportedResolutions).toEqual(['1', '3', '5', '15', '30', '60', '240', '1D', '1W', '1M']);
    expect((await feed.searchSymbols('eth / usdt')).map(x => x.symbol)).toEqual(['BINANCE:ETHUSDT']);
    expect((await feed.searchSymbols('old')).length).toBe(0);
    expect(fetcher.mock.calls).toHaveLength(1);
  });

  it('preserves Hyperliquid coin case and uses price-dependent tick sizes', async () => {
    vi.stubGlobal('fetch', async () => response(hlMeta));
    const feed = new CryptoDatafeed({ venue: 'hyperliquid' });
    const symbol = await feed.resolveSymbol('HYPERLIQUID:KPEPE');
    expect(symbol).toMatchObject({ symbol: 'HYPERLIQUID:kPEPE', pricePrecision: 6, volumePrecision: 0, type: 'crypto' });
    expect(typeof symbol.tickSize === 'function' && symbol.tickSize(0.01234)).toBe(0.000001);
    expect(typeof symbol.tickSize === 'function' && symbol.tickSize(1234.5)).toBe(0.1);
    expect(typeof symbol.tickSize === 'function' && symbol.tickSize(123456)).toBe(1);
    expect((await feed.searchSymbols('old')).length).toBe(0);
  });

  it('keeps the full warmup window and emits only fresh active snapshots', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    let failed = false;
    vi.stubGlobal('fetch', async (path: string) => path.includes('/meta?') ? response(binanceMeta) : failed ? Response.json({ error: 'offline' }, { status: 502 }) : response(klines));
    const feed = new CryptoDatafeed({ venue: 'binance' });
    const info = await feed.resolveSymbol('BTCUSDT');
    const snapshots: unknown[] = [];
    feed.onSnapshot = snapshot => snapshots.push(snapshot);
    const result = await feed.getBars(info, '1', { from: klines[390]![0] as number, to: Infinity, countBack: 10 });
    expect(result.bars.length).toBe(400);
    expect(result.noMoreData).toBe(true);
    expect(snapshots).toHaveLength(0);
    const stop1 = feed.subscribeBars(info, '1', () => {});
    const stop2 = feed.subscribeBars(info, '1', () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({ symbol: 'BINANCE:BTCUSDT', resolution: '1', requestedAt: 1_800_000_000_000 });
    stop1();
    failed = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(snapshots).toHaveLength(1);
    await expect(feed.getBars(info, '1', { from: 0, to: Infinity })).rejects.toThrow('offline');
    stop2();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('maps Hyperliquid source OHLCV fields without fabricating bars', async () => {
    vi.stubGlobal('fetch', async (path: string) => path.includes('/meta?') ? response(hlMeta) : response([{ t: 1_700_000_000_000, T: 1_700_000_059_999, s: 'kPEPE', i: '1m', o: '0.01', h: '0.013', l: '0.009', c: '0.012', v: '1000', n: 3 }]));
    const feed = new CryptoDatafeed({ venue: 'hyperliquid' });
    const info = await feed.resolveSymbol('kPEPE');
    expect((await feed.getBars(info, '1', { from: 0, to: Infinity })).bars).toEqual([{ time: 1_700_000_000_000, open: 0.01, high: 0.013, low: 0.009, close: 0.012, volume: 1000 }]);
  });

  it('rejects malformed provider candles instead of publishing a partial snapshot', async () => {
    vi.stubGlobal('fetch', async (path: string) => path.includes('/meta?') ? response(binanceMeta) : response([...klines, [1_750_000_000_000, '100', '50', '90', '105', '12']]));
    const feed = new CryptoDatafeed({ venue: 'binance' });
    const info = await feed.resolveSymbol('BTCUSDT');
    await expect(feed.getBars(info, '1', { from: 0, to: Infinity })).rejects.toThrow();
  });
});
