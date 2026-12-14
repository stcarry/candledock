import {resolutionToMs,type Bar} from '@funnest/charts';

const minute = resolutionToMs('1');
const interval = resolutionToMs('3');

/** Build aligned 3-minute OHLCV from Yahoo's minute candles. Gaps stay empty. */
export function aggregateThreeMinuteBars(bars: readonly Bar[]): Bar[] {
  const minutes = new Map<number,Bar>();
  for (const bar of bars) {
    // Yahoo sometimes appends a price tick at a non-candle timestamp.
    if (bar.time % minute === 0) minutes.set(bar.time,bar);
  }
  const result: Bar[] = [];
  let current: Bar | undefined;
  for (const bar of [...minutes.values()].sort((a,b)=>a.time-b.time)) {
    const time = Math.floor(bar.time / interval) * interval;
    if (!current || current.time !== time) {
      current = {...bar,time};
      result.push(current);
      continue;
    }
    current.high = Math.max(current.high,bar.high);
    current.low = Math.min(current.low,bar.low);
    current.close = bar.close;
    if (bar.volume !== undefined) current.volume = (current.volume ?? 0) + bar.volume;
  }
  return result;
}
