// Added by CandleDock contributors. Language of the paper-trading engine's user-facing messages.
// The chart sets it from its `locale` option (and `setLocale`); tests and headless callers get Korean.
import type { Locale } from '../model/time-format.js';

let current: Locale = 'ko';

export function setCustomLocale(locale: Locale): void {
  current = locale;
}

/** The Korean text unchanged, or its English counterpart when the active locale is English. */
export function msg(ko: string, en: string): string {
  return current === 'en' ? en : ko;
}
