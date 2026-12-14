import {isIntradayResolution, resolutionToMs, type Bar, type SymbolInfo} from '@funnest/charts';

type MarketSession = NonNullable<Bar['marketSession']>;
type ProviderPeriod = {start:number; end:number};
export type CurrentTradingPeriods = Partial<Record<MarketSession, ProviderPeriod>>;
export type HistoricalTradingPeriods = Partial<Record<MarketSession, ProviderPeriod[][]>> | ProviderPeriod[][];

export function supportsExtendedHours(symbol: SymbolInfo | null | undefined, resolution: string | null | undefined) {
  return !!symbol?.extendedHoursAvailable && !!resolution && isIntradayResolution(resolution);
}

export function annotateYahooSessions(
  bars: readonly Bar[], resolution: string, historical?: HistoricalTradingPeriods, current?: CurrentTradingPeriods,
): Bar[] {
  const intervals = new Map<number, {start:number; end:number; phase:MarketSession}>();
  const add = (phase:MarketSession, period:ProviderPeriod) => {
    const start = period.start * 1000, end = period.end * 1000;
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) intervals.set(start,{start,end,phase});
  };
  for (const phase of ['pre','regular','post'] as const) {
    const rows = Array.isArray(historical) ? (phase === 'regular' ? historical : undefined) : historical?.[phase];
    for (const period of rows?.flat() ?? []) add(phase,period);
    const latest = current?.[phase];
    if (latest) add(phase,latest);
  }
  const sessions = [...intervals.values()].sort((a,b) => a.start-b.start);
  const candles = [...new Map(bars.map(bar=>[bar.time,bar])).values()].sort((a,b) => a.time-b.time);
  const duration = resolutionToMs(resolution);
  const result: Bar[] = [];
  let index = 0;
  for (const bar of candles) {
    while (index < sessions.length && sessions[index]!.end <= bar.time) index++;
    const session = sessions[index];
    if (!session || bar.time < session.start) {
      result.push(bar);
      continue;
    }
    // Yahoo can append a latest-price tick to the candle array at an off-grid time.
    if ((bar.time - session.start) % duration !== 0) continue;
    result.push({...bar, marketSession:session.phase, endTime:Math.min(bar.time+duration,session.end)});
  }
  return result;
}
