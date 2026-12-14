'use strict';
// `CandleDock --smoke-test --report <file>`: real-window end-to-end check used by the Windows CI job
// (and runnable on any desktop). Exit code 0 only when every check passed; the JSON report says why not.
const fs = require('node:fs');

const evaluate = (win, code) => win.webContents.executeJavaScript(code, true);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(win, condition, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try { if ((await evaluate(win, condition)) === true) return; } catch { /* page still loading */ }
    await sleep(300);
  }
  const text = await evaluate(win, 'document.body ? document.body.innerText.slice(0, 600) : ""').catch(() => '');
  throw new Error(`Timeout waiting for ${label}. Page text: ${text}`);
}

async function runSmoke({ chart, openBacktest, workerAvailable, report, screenshots, exit }) {
  const result = { ok: false, platform: process.platform, checks: {} };
  const check = (name, ok, detail) => { result.checks[name] = ok ? true : { failed: detail ?? 'false' }; if (!ok) throw new Error(`Check failed: ${name}${detail ? ` (${detail})` : ''}`); };
  const finish = (ok, error) => {
    result.ok = ok;
    if (error) result.error = String(error.message ?? error);
    if (report) fs.writeFileSync(report, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    exit(ok ? 0 : 1);
  };
  // `--screenshots <dir>` saves what the windows actually rendered (attached to the CI run).
  const shoot = async (win, name) => {
    if (!screenshots) return;
    await sleep(1500);
    fs.mkdirSync(screenshots, { recursive: true });
    fs.writeFileSync(`${screenshots}/${name}.png`, (await win.webContents.capturePage()).toPNG());
  };
  const watchdog = setTimeout(() => finish(false, new Error('Smoke test timed out after 5 minutes')), 300_000);
  try {
    await waitFor(chart, 'Boolean(window.chart && chart.bars && chart.bars.length > 50)', 120_000, 'chart bars (market data through the bridge)');
    const info = JSON.parse(await evaluate(chart, 'JSON.stringify({desktop:window.__funnestDesktop===true,symbol:chart.symbolInfo.symbol,bars:chart.bars.length,lang:document.documentElement.lang,indicators:chart.getIndicators().length,notification:typeof Notification})'));
    result.chart = info;
    await shoot(chart, 'chart');
    check('bridgeInstalled', info.desktop);
    check('marketDataLoaded', info.bars > 50, `${info.bars} bars`);
    check('defaultIndicators', info.indicators >= 2, String(info.indicators));
    check('notificationPermission', (await evaluate(chart, "window.webkit.messageHandlers.desktop.postMessage({action:'requestPermission'})")) === 'granted');
    check('unsupportedActionRejected', (await evaluate(chart, "window.webkit.messageHandlers.desktop.postMessage({action:'definitely-not-an-action'}).then(() => false, (e) => /Unsupported|지원하지/.test(e.message))")) === true);
    let history;
    for (let attempt = 0; attempt < 3; attempt++) { // the provider is a public API: retry transient failures
      history = await evaluate(chart, "window.webkit.messageHandlers.desktop.postMessage({action:'market',path:'/api/history?symbol=MSFT&interval=1d'}).then((r) => ({status:r.status,rows:r.body?.data?.chart?.result?.[0]?.timestamp?.length ?? 0}))");
      if (history.status === 200) break;
      await sleep(3000);
    }
    check('marketThroughBridge', history.status === 200 && history.rows > 100, JSON.stringify(history));
    if (workerAvailable) {
      const portfolios = await evaluate(chart, "window.webkit.messageHandlers.desktop.postMessage({action:'backtest',path:'/api/portfolios',method:'GET',body:'',lang:'en'}).then((r) => ({status:r.status,list:Array.isArray(r.body)}))");
      check('backtestWorker', portfolios.status === 200 && portfolios.list, JSON.stringify(portfolios));
      const win = openBacktest();
      await waitFor(win, "document.readyState === 'complete' && document.body.innerText.length > 200", 60_000, 'backtest page');
      const page = JSON.parse(await evaluate(win, 'JSON.stringify({lang:document.documentElement.lang,bridge:window.__funnestDesktop===true,flag:window.__funnestBacktest===true})'));
      check('backtestPage', page.bridge && page.flag, JSON.stringify(page));
      result.backtestPageLang = page.lang;
      await shoot(win, 'backtest');
    } else {
      result.checks.backtestWorker = 'skipped (no bundled worker)';
    }
    clearTimeout(watchdog);
    finish(true);
  } catch (error) {
    clearTimeout(watchdog);
    finish(false, error);
  }
}

module.exports = { runSmoke };
