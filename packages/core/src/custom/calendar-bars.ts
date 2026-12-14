import type { Bar } from '../types.js';
import { DAY_MS } from '../resolution.js';

export type CalendarResolution = '1W' | '1M';

export function isCalendarResolution(resolution: string): resolution is CalendarResolution {
  return resolution === '1W' || resolution === '1M';
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Numeric key for the exchange's calendar week (Monday start) or month. */
export function calendarPeriod(time: number, resolution: CalendarResolution, timezone: string): number {
  let format = dateFormats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en', {
      timeZone: timezone, calendar: 'gregory', year: 'numeric', month: 'numeric', day: 'numeric',
    });
    dateFormats.set(timezone, format);
  }
  const parts = format.formatToParts(time);
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  if (resolution === '1M') return year * 12 + month - 1;
  const day = Number(parts.find(part => part.type === 'day')?.value);
  // January 1, 1970 was Thursday. The preceding Monday was epoch day -3.
  return Math.floor((Date.UTC(year, month - 1, day) / DAY_MS + 3) / 7);
}

/** Merge daily bars in chronological order. Keep the first actual trading timestamp. */
export function aggregateCalendarBars(bars: readonly Bar[], resolution: CalendarResolution, timezone = 'UTC'): Bar[] {
  const result: Bar[] = [];
  let period: number | undefined;
  let current: Bar | undefined;
  for (const daily of bars) {
    const key = calendarPeriod(daily.time, resolution, timezone);
    if (!current || key !== period) {
      current = { ...daily };
      period = key;
      result.push(current);
      continue;
    }
    current.high = Math.max(current.high, daily.high);
    current.low = Math.min(current.low, daily.low);
    current.close = daily.close;
    if (current.volume !== undefined || daily.volume !== undefined) {
      current.volume = (current.volume ?? 0) + (daily.volume ?? 0);
    }
  }
  return result;
}
