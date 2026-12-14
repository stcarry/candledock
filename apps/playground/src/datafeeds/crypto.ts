import { aggregateCalendarBars, isCalendarResolution } from '@funnest/charts';
import { createT, intlLocale } from '../i18n';
import type { Bar, BarsRequest, BarsResult, ConnectionState, Datafeed, SymbolInfo, SymbolSearchResult } from '@funnest/charts';

const t = createT({
  ko: {
    invalidResp: '잘못된 가상자산 시세 응답입니다.',
    quoteStatus: '시세 응답 {status}',
    unsupportedVenue: '지원하지 않는 가상자산 거래소입니다.',
    venueMismatch: '거래소와 종목이 일치하지 않습니다.',
    invalidSymbol: '잘못된 가상자산 종목입니다.',
    binanceSymbols: 'Binance 종목 정보를 읽지 못했습니다.',
    binanceTick: 'Binance 가격 단위를 읽지 못했습니다.',
    hlSymbols: 'Hyperliquid 종목 정보를 읽지 못했습니다.',
    hlTick: 'Hyperliquid 가격 단위를 읽지 못했습니다.',
    perpSuffix: ' 무기한',
    hlName: '{name} / USDC 무기한',
    notFound: '{prefix}: 종목을 찾지 못했습니다 ({raw}).',
    unsupportedInterval: '지원하지 않는 주기입니다.',
    noBars: '가상자산 봉 시세가 없습니다.',
    badBinanceBar: '잘못된 Binance 봉 시세입니다.',
    badHlBar: '잘못된 Hyperliquid 봉 시세입니다.',
    hlBarMismatch: 'Hyperliquid 봉의 종목 또는 주기가 일치하지 않습니다.',
    badBar: '잘못된 가상자산 봉 시세입니다.',
    updated: '{symbol} · {market} · {time} 갱신',
    refreshFailed: '{symbol} · 시세 갱신 실패 · {error}',
    perpOnly: 'Binance 무기한선물의 기준가만 지원합니다.',
    badBasis: '잘못된 Binance 기준가 응답입니다.',
    marketBinance: 'Binance 현물',
    marketBinancePerp: 'Binance 무기한선물',
    marketHyperliquid: 'Hyperliquid 무기한',
  },
  en: {
    invalidResp: 'Invalid crypto quote response.',
    quoteStatus: 'Quote response {status}',
    unsupportedVenue: 'Unsupported crypto exchange.',
    venueMismatch: 'Exchange and symbol do not match.',
    invalidSymbol: 'Invalid crypto symbol.',
    binanceSymbols: 'Could not read Binance symbol info.',
    binanceTick: 'Could not read the Binance price tick.',
    hlSymbols: 'Could not read Hyperliquid symbol info.',
    hlTick: 'Could not read the Hyperliquid price tick.',
    perpSuffix: ' Perpetual',
    hlName: '{name} / USDC Perpetual',
    notFound: '{prefix}: symbol not found ({raw}).',
    unsupportedInterval: 'Unsupported timeframe.',
    noBars: 'No crypto candle data.',
    badBinanceBar: 'Invalid Binance candle data.',
    badHlBar: 'Invalid Hyperliquid candle data.',
    hlBarMismatch: 'Hyperliquid candle symbol or timeframe does not match.',
    badBar: 'Invalid crypto candle data.',
    updated: '{symbol} · {market} · updated {time}',
    refreshFailed: '{symbol} · Quote refresh failed · {error}',
    perpOnly: 'Only Binance perpetual futures reference prices are supported.',
    badBasis: 'Invalid Binance reference price response.',
    marketBinance: 'Binance Spot',
    marketBinancePerp: 'Binance Perpetual Futures',
    marketHyperliquid: 'Hyperliquid Perpetuals',
  },
});

export type CryptoVenue = 'binance' | 'binance-perp' | 'hyperliquid';
export interface CryptoSnapshot { symbol: string; resolution: string; bars: Bar[]; requestedAt: number; session?: { start: number; end: number } }

const INTERVALS: Record<string, string> = { '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '240': '4h', '1D': '1d', '1W': '1d', '1M': '1d' };
const SUPPORTED = Object.keys(INTERVALS);
const MARKET_KEYS = { binance: 'marketBinance', 'binance-perp': 'marketBinancePerp', hyperliquid: 'marketHyperliquid' } as const;
const marketName = (venue: CryptoVenue) => t(MARKET_KEYS[venue]);
const CATALOG_TTL = 10 * 60_000;
const ASSET_NAMES: Record<string, string> = { BTC: 'Bitcoin 비트코인', ETH: 'Ethereum 이더리움', SOL: 'Solana 솔라나', BNB: 'Binance Coin', XRP: 'Ripple 리플', DOGE: 'Dogecoin 도지코인', HYPE: 'Hyperliquid 하이퍼리퀴드' };
const POPULAR = ['BTCUSDT', 'BTC', 'ETHUSDT', 'ETH', 'SOLUSDT', 'SOL', 'HYPE', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT'];

interface BinanceSymbol {
  symbol: string; status: string; baseAsset: string; quoteAsset: string; isSpotTradingAllowed?: boolean; contractType?: string; marginAsset?: string;
  filters: { filterType: string; tickSize?: string; stepSize?: string }[];
}
interface HyperAsset { name: string; szDecimals: number; isDelisted?: boolean }
interface HyperContext { markPx?: string; prevDayPx?: string }
interface Subscriber { onBar: (bar: Bar) => void; onConnection?: (state: ConnectionState) => void; lastTime?: number }
interface Stream { symbol: string; resolution: string; subscribers: Set<Subscriber>; timer: ReturnType<typeof setInterval> }

function number(value: unknown): number {
  if ((typeof value !== 'number' && typeof value !== 'string') || value === '') throw new Error(t('invalidResp'));
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(t('invalidResp'));
  return n;
}

function precision(value: number): number {
  const [coefficient = '', exponent = '0'] = value.toString().split('e');
  return Math.max(0, (coefficient.split('.')[1]?.length ?? 0) - Number(exponent));
}

async function json<T>(fetcher: typeof fetch,path: string): Promise<{ data: T; requestedAt: number }> {
  const response = await fetcher(path, { cache: 'no-store' });
  const envelope = await response.json() as { data: T; requestedAt: number; error?: string };
  if (!response.ok) throw new Error(envelope.error ?? t('quoteStatus',{status:response.status}));
  if (!envelope || !Number.isFinite(envelope.requestedAt) || envelope.requestedAt <= 0 || envelope.data == null) throw new Error(t('invalidResp'));
  return envelope;
}

/** Public spot / perpetual chart data. Only the local, read-only crypto proxy is used. */
export class CryptoDatafeed implements Datafeed {
  onSnapshot: (snapshot: CryptoSnapshot) => void = () => {};
  onStatus: (status: string) => void = () => {};
  private readonly venue: CryptoVenue;
  private readonly prefix: string;
  private catalog: { expires: number; symbols: SymbolSearchResult[] } | undefined;
  private catalogRequest: Promise<SymbolSearchResult[]> | undefined;
  private readonly pending = new Map<string, Promise<CryptoSnapshot>>();
  private readonly streams = new Map<string, Stream>();

  constructor({ venue }: { venue: CryptoVenue }, private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {
    if (!Object.hasOwn(MARKET_KEYS,venue)) throw new Error(t('unsupportedVenue'));
    this.venue = venue;
    this.prefix = venue.toUpperCase();
  }

  private rawSymbol(input: string): string {
    const parts = input.trim().split(':');
    if (parts.length > 2 || (parts.length === 2 && parts[0]!.toUpperCase() !== this.prefix)) throw new Error(t('venueMismatch'));
    const symbol = parts.at(-1)!;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(symbol)) throw new Error(t('invalidSymbol'));
    return this.venue === 'hyperliquid' ? symbol : symbol.toUpperCase();
  }

  private baseInfo(symbol: string, name: string, pricePrecision: number, tickSize: SymbolInfo['tickSize'], volumePrecision?: number): SymbolSearchResult {
    return { symbol: `${this.prefix}:${symbol}`, name, exchange: this.venue === 'binance-perp' ? marketName(this.venue) : this.venue === 'binance' ? 'Binance' : 'Hyperliquid', timezone: 'UTC', session: '24x7', type: 'crypto', pricePrecision, tickSize, supportedResolutions: [...SUPPORTED], ...(volumePrecision === undefined ? {} : { volumePrecision }) };
  }

  private async loadCatalog(): Promise<SymbolSearchResult[]> {
    if (this.catalog && this.catalog.expires > Date.now()) return this.catalog.symbols;
    if (this.catalogRequest) return this.catalogRequest;
    this.catalogRequest = (async () => {
      let symbols: SymbolSearchResult[];
      if (this.venue !== 'hyperliquid') {
        const { data } = await json<{ symbols: BinanceSymbol[] }>(this.fetcher,`/api/crypto/meta?venue=${this.venue}`);
        if (!Array.isArray(data.symbols)) throw new Error(t('binanceSymbols'));
        const perpetual = this.venue === 'binance-perp';
        symbols = data.symbols.filter(s => s.status === 'TRADING' && (perpetual
          ? s.contractType === 'PERPETUAL' && ['USDT','USDC'].includes(s.marginAsset ?? '') && /^[A-Z0-9]{1,32}$/.test(s.symbol)
          : s.isSpotTradingAllowed !== false)).map(s => {
          const tick = number(s.filters.find(f => f.filterType === 'PRICE_FILTER')?.tickSize);
          if (tick <= 0) throw new Error(t('binanceTick'));
          const step = s.filters.find(f => f.filterType === 'LOT_SIZE')?.stepSize;
          return this.baseInfo(s.symbol, `${s.baseAsset} / ${s.quoteAsset}${perpetual?t('perpSuffix'):''}`, precision(tick), tick, step ? precision(number(step)) : undefined);
        });
      } else {
        const { data } = await json<[{ universe: HyperAsset[] }, HyperContext[]]>(this.fetcher,`/api/crypto/meta?venue=${this.venue}`);
        if (!Array.isArray(data) || !Array.isArray(data[0]?.universe) || !Array.isArray(data[1])) throw new Error(t('hlSymbols'));
        symbols = data[0].universe.flatMap((asset, index) => {
          if (asset.isDelisted) return [];
          if (!Number.isInteger(asset.szDecimals) || asset.szDecimals < 0 || asset.szDecimals > 6) throw new Error(t('hlTick'));
          const decimals = 6 - asset.szDecimals;
          // Perps permit 5 significant figures, at most (6 - szDecimals) decimal places,
          // and every integer price. The tick therefore changes with the price.
          const tick = (price: number) => price > 0 ? Math.min(1, Math.max(10 ** -decimals, 10 ** (Math.floor(Math.log10(price)) - 4))) : 10 ** -decimals;
          const info = this.baseInfo(asset.name, t('hlName',{name:asset.name}), decimals, tick, asset.szDecimals);
          const context = data[1][index];
          const mark = Number(context?.markPx);
          const previous = Number(context?.prevDayPx);
          if (Number.isFinite(mark) && mark > 0) info.price = mark;
          if (Number.isFinite(mark) && Number.isFinite(previous) && previous > 0) info.changePercent = (mark / previous - 1) * 100;
          return [info];
        });
      }
      this.catalog = { symbols, expires: Date.now() + CATALOG_TTL };
      return symbols;
    })();
    try { return await this.catalogRequest; }
    catch (error) { this.catalog = undefined; throw error; }
    finally { this.catalogRequest = undefined; }
  }

  async resolveSymbol(input: string): Promise<SymbolInfo> {
    const raw = this.rawSymbol(input);
    const symbol = (await this.loadCatalog()).find(s => s.symbol.toUpperCase() === `${this.prefix}:${raw}`.toUpperCase());
    if (!symbol) throw new Error(t('notFound',{prefix:this.prefix,raw}));
    return symbol;
  }

  async searchSymbols(query: string): Promise<SymbolSearchResult[]> {
    const normalize = (text: string) => text.toUpperCase().replace(/[\s/:_-]/g, '');
    const q = normalize(query.replace(new RegExp(`^${this.prefix}:`, 'i'), ''));
    return (await this.loadCatalog()).filter(s => {
      const raw = s.symbol.split(':')[1]!;
      const asset = raw.replace(/USDT$|USDC$/, '');
      return !q || normalize(`${s.symbol} ${s.name} ${ASSET_NAMES[asset] ?? ''}`).includes(q);
    }).sort((a, b) => {
      const rank = (s: string) => { const position = POPULAR.indexOf(s.split(':')[1]!); return position < 0 ? POPULAR.length : position; };
      return rank(a.symbol) - rank(b.symbol) || a.symbol.localeCompare(b.symbol);
    }).slice(0, 100);
  }

  private history(symbol: string, resolution: string): Promise<CryptoSnapshot> {
    const interval = INTERVALS[resolution];
    if (!interval) return Promise.reject(new Error(t('unsupportedInterval')));
    const raw = this.rawSymbol(symbol);
    const fullSymbol = `${this.prefix}:${raw}`;
    const key = `${fullSymbol}|${resolution}`;
    const existing = this.pending.get(key);
    if (existing) return existing;
    const request = (async () => {
      try {
        const aggregate = isCalendarResolution(resolution) && this.venue !== 'binance-perp';
        const requestResolution = aggregate ? '1D' : resolution;
        const { data, requestedAt } = await json<unknown>(this.fetcher,`/api/crypto/history?venue=${this.venue}&symbol=${encodeURIComponent(raw)}&resolution=${encodeURIComponent(requestResolution)}`);
        if (!Array.isArray(data) || data.length === 0) throw new Error(t('noBars'));
        const mapped = data.map((row: unknown): Bar => {
          let fields: unknown[];
          if (this.venue !== 'hyperliquid') {
            if (!Array.isArray(row) || row.length < 6) throw new Error(t('badBinanceBar'));
            fields = row.slice(0, 6);
          } else {
            if (!row || typeof row !== 'object') throw new Error(t('badHlBar'));
            const candle = row as Record<string, unknown>;
            if (candle.s !== raw || candle.i !== interval) throw new Error(t('hlBarMismatch'));
            fields = [candle.t, candle.o, candle.h, candle.l, candle.c, candle.v];
          }
          const [time, open, high, low, close, volume] = fields.map(number) as [number, number, number, number, number, number];
          if (!Number.isInteger(time) || time < 0 || low < 0 || volume < 0 || low > Math.min(open, close) || high < Math.max(open, close, low)) throw new Error(t('badBar'));
          return { time, open, high, low, close, volume };
        });
        const dailyOrIntraday = [...new Map(mapped.map(bar => [bar.time, bar])).values()].sort((a, b) => a.time - b.time);
        const bars = aggregate && isCalendarResolution(resolution) ? aggregateCalendarBars(dailyOrIntraday, resolution) : dailyOrIntraday;
        const snapshot: CryptoSnapshot = { symbol: fullSymbol, resolution, bars, requestedAt };
        this.onStatus(t('updated',{symbol:fullSymbol,market:marketName(this.venue),time:new Date(requestedAt).toLocaleTimeString(intlLocale())}));
        if (this.streams.has(key)) this.onSnapshot(snapshot);
        return snapshot;
      } catch (error) {
        this.onStatus(t('refreshFailed',{symbol:fullSymbol,error:error instanceof Error ? error.message : String(error)}));
        throw error;
      }
    })();
    this.pending.set(key, request);
    void request.finally(() => { if (this.pending.get(key) === request) this.pending.delete(key); }).catch(() => {});
    return request;
  }

  async markPrice(symbol: string): Promise<{ price: number; time: number }> {
    if (this.venue !== 'binance-perp') throw new Error(t('perpOnly'));
    const raw = this.rawSymbol(symbol);
    const { data } = await json<{ symbol?: unknown; markPrice?: unknown; time?: unknown }>(
      this.fetcher, `/api/crypto/mark?venue=binance-perp&symbol=${encodeURIComponent(raw)}`,
    );
    const price = number(data.markPrice);
    const time = number(data.time);
    if (data.symbol !== raw || price <= 0 || !Number.isInteger(time) || time <= 0) {
      throw new Error(t('badBasis'));
    }
    return { price, time };
  }

  async alertSnapshot(symbol: string, resolution: string) {
    return this.history(symbol,resolution);
  }

  async getBars(symbol: SymbolInfo, resolution: string, request: BarsRequest): Promise<BarsResult> {
    const snapshot = await this.history(symbol.symbol, resolution);
    // The fixed provider window includes SMA 365 warmup: Binance's latest 1000 bars,
    // Hyperliquid's latest 5000 (or fewer for a recently listed market). No pagination.
    return { bars: snapshot.bars.filter(bar => bar.time <= request.to), noMoreData: true };
  }

  private async refresh(stream: Stream): Promise<void> {
    const key = `${stream.symbol}|${stream.resolution}`;
    try {
      const snapshot = await this.history(stream.symbol, stream.resolution);
      if (this.streams.get(key) !== stream) return;
      for (const subscriber of stream.subscribers) {
        subscriber.onConnection?.({ status: 'connected' });
        const fresh = subscriber.lastTime === undefined ? snapshot.bars.slice(-1) : snapshot.bars.filter(bar => bar.time >= subscriber.lastTime!);
        for (const bar of fresh) subscriber.onBar(bar);
        subscriber.lastTime = snapshot.bars.at(-1)!.time;
      }
    } catch {
      if (this.streams.get(key) === stream) for (const subscriber of stream.subscribers) subscriber.onConnection?.({ status: 'disconnected' });
    }
  }

  subscribeBars(symbol: SymbolInfo, resolution: string, onBar: (bar: Bar) => void, _onResetCache?: () => void, onConnection?: (state: ConnectionState) => void) {
    if (!INTERVALS[resolution]) throw new Error(t('unsupportedInterval'));
    const fullSymbol = `${this.prefix}:${this.rawSymbol(symbol.symbol)}`;
    const key = `${fullSymbol}|${resolution}`;
    const subscriber: Subscriber = { onBar, ...(onConnection ? { onConnection } : {}) };
    let stream = this.streams.get(key);
    if (!stream) {
      const subscribers = new Set<Subscriber>();
      stream = { symbol: fullSymbol, resolution, subscribers, timer: setInterval(() => { void this.refresh(stream!); }, 60_000) };
      this.streams.set(key, stream);
    }
    stream.subscribers.add(subscriber);
    onConnection?.({ status: 'connecting' });
    void this.refresh(stream);
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      stream!.subscribers.delete(subscriber);
      if (stream!.subscribers.size === 0) { clearInterval(stream!.timer); this.streams.delete(key); }
    };
  }
}
