// Added by CandleDock contributors. Shared language pack plumbing for the app UI (ko / en).
//
// Every module owns its own `{ko, en}` message tables and builds a typed `t()` with `createT`.
// TypeScript requires the `en` table to have exactly the keys of the `ko` table, so a missing
// translation is a compile error. The language is fixed for the lifetime of the page; changing it
// persists the choice and reloads (layouts and practice accounts live in localStorage).
export type Lang = 'ko' | 'en';
export const LANG_KEY = 'candledock-lang';

type Vars = Record<string, string | number>;

let current: Lang | undefined;

/** Stored choice first, then the system language (Korean → ko, everything else → en). */
export function detectLang(): Lang {
  try {
    const stored = typeof window === 'undefined' ? null : localStorage.getItem(LANG_KEY);
    if (stored === 'ko' || stored === 'en') return stored;
  } catch { /* storage unavailable: fall through to the system language */ }
  const system = (typeof navigator !== 'undefined' ? (navigator.languages?.[0] ?? navigator.language) : '') ?? '';
  return system.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

export function getLang(): Lang {
  return (current ??= detectLang());
}

/** Locale tag for Intl / toLocaleString. */
export function intlLocale(): string {
  return getLang() === 'ko' ? 'ko-KR' : 'en-US';
}

/** Tests only: switch language without touching storage or reloading. */
export function setLangForTest(lang: Lang | undefined): void {
  current = lang;
}

/** Persist the choice and reload so every panel is rebuilt in the new language. */
export function setLang(lang: Lang): void {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* choice applies to this session only */ }
  current = lang;
  location.reload();
}

/** `{name}` placeholders. Unknown placeholders are left as written. */
export function format(template: string, vars?: Vars): string {
  return vars ? template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole)) : template;
}

export function createT<D extends Record<string, string>>(dict: { ko: D; en: Record<keyof D, string> }) {
  return (key: keyof D, vars?: Vars): string => format(dict[getLang()][key], vars);
}

/**
 * Static markup: fills `[data-i18n]` (textContent), `[data-i18n-title]`, `[data-i18n-aria]`,
 * `[data-i18n-placeholder]` from the table. Elements whose key is missing are left untouched.
 */
export function applyDom(t: (key: never, vars?: Vars) => string, keys: readonly string[], root: ParentNode = document): void {
  const known = new Set<string>(keys);
  const tr = t as unknown as (key: string) => string;
  const text = (el: Element, attr: string, set: (value: string) => void) => {
    const key = el.getAttribute(attr);
    if (key && known.has(key)) set(tr(key));
  };
  root.querySelectorAll('[data-i18n]').forEach((el) => text(el, 'data-i18n', (v) => { el.textContent = v; }));
  root.querySelectorAll('[data-i18n-title]').forEach((el) => text(el, 'data-i18n-title', (v) => el.setAttribute('title', v)));
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => text(el, 'data-i18n-aria', (v) => el.setAttribute('aria-label', v)));
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => text(el, 'data-i18n-placeholder', (v) => el.setAttribute('placeholder', v)));
  document.documentElement.lang = getLang();
}
