// Language pack smoke test (real browser): English mode shows no Korean UI text anywhere in the
// app chrome, Korean mode is unchanged, and the language toggle persists and reloads.
// Usage: node scripts/i18n-smoke.mjs [baseUrl]   (playground dev server, default http://127.0.0.1:4328)
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const base = process.argv[2] ?? 'http://127.0.0.1:4328';
const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});
const HANGUL = /[ㄱ-ㆎ가-힣]/;

/** Every visible text node / attribute a user can read (DOM only; canvas text is covered by the unit tests). */
async function visibleKorean(page) {
  return page.evaluate(() => {
    const re = /[ㄱ-ㆎ가-힣]/;
    const found = new Set();
    const visible = (el) => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || ['SCRIPT', 'STYLE', 'TEXTAREA'].includes(el.tagName)) continue;
      if (el.closest('[data-market-data]')) continue;
      if (re.test(n.nodeValue) && visible(el)) found.add(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}: ${n.nodeValue.trim().slice(0, 80)}`);
    }
    for (const el of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
      if (!visible(el)) continue;
      for (const attr of ['title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(attr);
        if (v && re.test(v)) found.add(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}[${attr}]: ${v.slice(0, 80)}`);
      }
    }
    return [...found];
  });
}

async function open(lang) {
  const ctx = await browser.newContext({locale: lang === 'en' ? 'en-US' : 'ko-KR', viewport: {width: 1440, height: 1000}});
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/?symbol=AAPL`);
  await page.waitForFunction(() => window.chart?.bars?.length > 365, null, {timeout: 45_000});
  await page.waitForTimeout(800);
  return {ctx, page, errors};
}

const failures = [];
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(what);
};

// ── English (system language en-US, nothing stored) ─────────────────
{
  const {ctx, page, errors} = await open('en');
  check(await page.evaluate(() => document.documentElement.lang) === 'en', 'en: <html lang="en">');
  check((await page.textContent('#practice-toggle')) === 'Paper trading', 'en: static button translated');
  check((await page.textContent('#locale')) === 'English', 'en: language button shows the current language');
  let hits = await visibleKorean(page);
  check(hits.length === 0, 'en: no Korean on the main screen', hits.join(' | '));

  // Desktop-only features need the native bridge; stub it the way the Swift/Electron shells answer.
  const bridgeStub = () => {
    window.webkit = {messageHandlers: {desktop: {postMessage: async (m) => {
      if (m.action === 'telegramStatus') return false;
      if (m.action === 'telegramInbox') return [];
      if (m.action === 'market') return {status: 502, body: {error: 'stub'}};
      return true;
    }}}};
  };
  const steps = [
    ['trade review panel', null, async (p) => { await p.click('#trade-review-toggle'); }, '/?symbol=AAPL', '#trade-review-panel'],
    // The "Paper trading" button opens a native window in the desktop app; the same screen is `?workspace=practice`.
    ['paper trading workspace (stocks)', null, async () => {}, '/?workspace=practice&symbol=AAPL&resolution=1D', '#practice-panel'],
    ['paper trading workspace (futures)', null, async () => {}, '/?workspace=practice&symbol=BINANCE-PERP%3ABTCUSDT&resolution=15', '#practice-panel'],
    ['backtest panel', null, async (p) => { await p.click('#backtest-toggle'); }, '/?symbol=AAPL', '#practice-panel'],
    ['telegram dialog', bridgeStub, async (p) => { await p.click('#telegram-alerts'); }, '/?symbol=AAPL', 'dialog[open], [role=dialog], .telegram-dialog'],
    ['indicator menu', null, async (p) => { await p.click('#indicator-visibility summary'); }],
    ['drawing tools', null, async (p) => { await p.click('#drawing-tools summary'); }],
    ['add-indicator dialog', null, async (p) => { await p.click('.fnc-btn-indicators'); }],
    ['chart tools menu', null, async (p) => { await p.click('.fnc-btn-tools'); }],
    ['chart settings dialog', null, async (p) => { await p.click('.fnc-btn-tools'); await p.click('.fnc-btn-settings'); }],
    ['symbol search', null, async (p) => { await p.click('.fnc-symbol'); }],
  ];
  for (const [name, init, action, url = '/?symbol=AAPL', mustShow] of steps) {
    const stepCtx = await browser.newContext({locale: 'en-US', viewport: {width: 1440, height: 1000}});
    const stepPage = await stepCtx.newPage();
    stepPage.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    try {
      if (init) await stepPage.addInitScript(init);
      await stepPage.goto(`${base}${url}`);
      await stepPage.waitForFunction(() => window.chart?.bars?.length > 50, null, {timeout: 45_000});
      await stepPage.waitForTimeout(1000);
      await action(stepPage);
      await stepPage.waitForTimeout(500);
      // Guard against passing vacuously: the surface under test must really be on screen.
      if (mustShow) assert.ok(await stepPage.evaluate((sel) => document.querySelector(sel)?.innerText.trim().length > 20, mustShow), `${name} is empty`);
      hits = await visibleKorean(stepPage);
      check(hits.length === 0, `en: no Korean in ${name}`, hits.slice(0, 6).join(' | '));
    } catch (e) {
      check(false, `en: could open ${name}`, String(e.message).split('\n')[0]);
    }
    await stepCtx.close();
  }
  check(errors.length === 0, 'en: no page errors', errors.join(' | '));

  // Toggle → Korean, persisted across reload.
  await page.reload();
  await page.waitForFunction(() => window.chart?.bars?.length > 365, null, {timeout: 45_000});
  await page.click('#locale');
  await page.waitForFunction(() => document.documentElement.lang === 'ko', null, {timeout: 20_000});
  await page.waitForFunction(() => window.chart?.bars?.length > 365, null, {timeout: 45_000});
  check((await page.textContent('#practice-toggle')) === '가상매매', 'toggle: Korean after switching');
  check(await page.evaluate(() => localStorage.getItem('candledock-lang')) === 'ko', 'toggle: choice stored');
  await page.reload();
  await page.waitForFunction(() => window.chart?.bars?.length > 365, null, {timeout: 45_000});
  check((await page.textContent('#practice-toggle')) === '가상매매', 'toggle: Korean survives a reload');
  await page.click('#locale');
  await page.waitForFunction(() => document.documentElement.lang === 'en', null, {timeout: 20_000});
  check(true, 'toggle: back to English');
  await ctx.close();
}

// ── Korean (system language ko-KR) stays Korean ─────────────────────
{
  const {ctx, page, errors} = await open('ko');
  check(await page.evaluate(() => document.documentElement.lang) === 'ko', 'ko: <html lang="ko">');
  check((await page.textContent('#practice-toggle')) === '가상매매', 'ko: static button unchanged');
  check((await page.textContent('#locale')) === '한국어', 'ko: language button shows 한국어');
  check(errors.length === 0, 'ko: no page errors', errors.join(' | '));
  await ctx.close();
}

await browser.close();
assert.equal(failures.length, 0, `${failures.length} check(s) failed: ${failures.join('; ')}`);
console.log('Language pack smoke PASS');
