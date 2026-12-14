'use strict';
// One isolated process per request, like the macOS shell: request/response go through temp files,
// which avoids pipe-buffer deadlocks for large backtest responses. Python serializes storage with a lock.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { tr } = require('./l10n');
const { UserError } = require('./errors');

const REQUEST_LIMIT = 10_000_000;
const RESPONSE_LIMIT = 80_000_000;
const active = new Set();

const normalizeLang = (lang, fallback) => ((typeof lang === 'string' ? lang : fallback).toLowerCase().startsWith('ko') ? 'ko' : 'en');

function terminateAll() {
  for (const child of active) child.kill();
}

async function runBacktest(message, { executable, args = [], dataDirectory, fallbackLang = 'en', timeoutMs = 240_000 }) {
  const input = JSON.stringify({ ...message, lang: normalizeLang(message.lang, fallbackLang) });
  if (input.length > REQUEST_LIMIT) throw new UserError(tr('백테스트 요청이 너무 큽니다.', 'The backtest request is too large.'), 'backtest');
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'candledock-worker-'));
  const files = { request: path.join(folder, 'request.json'), response: path.join(folder, 'response.json'), errors: path.join(folder, 'errors.log') };
  const handles = [];
  try {
    await fs.writeFile(files.request, input);
    await fs.mkdir(dataDirectory, { recursive: true });
    handles.push(await fs.open(files.request, 'r'), await fs.open(files.response, 'w'), await fs.open(files.errors, 'w'));
    const status = await new Promise((resolve, reject) => {
      const child = spawn(executable, args, {
        stdio: handles.map((h) => h.fd),
        windowsHide: true,
        env: {
          ...process.env,
          FUNNEST_BACKTEST_DATA: dataDirectory,
          MPLCONFIGDIR: path.join(dataDirectory, 'matplotlib'),
          PYTHONNOUSERSITE: '1',
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
        },
      });
      active.add(child);
      const timer = setTimeout(() => child.kill(), timeoutMs);
      child.once('error', (error) => { clearTimeout(timer); active.delete(child); reject(error); });
      child.once('close', (code) => { clearTimeout(timer); active.delete(child); resolve(code); });
    });
    await Promise.all(handles.splice(0).map((h) => h.close()));
    if (status !== 0) {
      const detail = await fs.readFile(files.errors, 'utf8').catch(() => '');
      throw new UserError(tr('백테스트 엔진 실행에 실패했습니다. ', 'The backtest engine failed to run. ') + detail.slice(-1600), 'backtest');
    }
    const size = (await fs.stat(files.response)).size;
    if (size > RESPONSE_LIMIT) throw new UserError(tr('결과가 너무 큽니다. 기간이나 종목 수를 줄여주세요.', 'The result is too large. Shorten the period or reduce the number of tickers.'), 'backtest');
    return JSON.parse(await fs.readFile(files.response, 'utf8'));
  } finally {
    await Promise.all(handles.map((h) => h.close().catch(() => {})));
    await fs.rm(folder, { recursive: true, force: true });
  }
}

module.exports = { runBacktest, terminateAll, normalizeLang };
