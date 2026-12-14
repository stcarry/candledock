'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setLanguage, tr } = require('../lib/l10n');
const { isTrustedUrl } = require('../lib/guard');
const { TelegramStore, credentials, buildRequest, send } = require('../lib/telegram');
const { readTextFile, safeFileName } = require('../lib/files');
const { listDrafts, dismissDraft } = require('../lib/inbox');
const { runBacktest } = require('../lib/backtest');

const TOKEN = '123456789:AAEhBP0av28_abcdefghijklmnopqrstuvwxy';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'candledock-test-'));

test('l10n follows the system language', () => {
  setLanguage('ko-KR'); assert.equal(tr('가', 'a'), '가');
  setLanguage('en-US'); assert.equal(tr('가', 'a'), 'a');
  setLanguage('ko'); assert.equal(tr('가', 'a'), '가');
  setLanguage(undefined); assert.equal(tr('가', 'a'), 'a');
});

test('guard accepts only files under the bundled web folder', () => {
  const web = path.join(tmp(), 'Web');
  fs.mkdirSync(web);
  assert.equal(isTrustedUrl(pathToFileURL(path.join(web, 'index.html')).href, web), true);
  assert.equal(isTrustedUrl(pathToFileURL(path.join(web, 'backtest', 'general.html')).href, web), true);
  assert.equal(isTrustedUrl(pathToFileURL(path.join(web, '..', 'secret.html')).href, web), false);
  assert.equal(isTrustedUrl(pathToFileURL(web + '-evil/index.html').href, web), false);
  assert.equal(isTrustedUrl('https://example.com/index.html', web), false);
  assert.equal(isTrustedUrl('not a url', web), false);
});

test('telegram credentials are validated before storing or sending', () => {
  assert.deepEqual(credentials(` ${TOKEN} `, ' -100123 '), { token: TOKEN, chatID: '-100123' });
  assert.deepEqual(credentials(TOKEN, '@my_channel'), { token: TOKEN, chatID: '@my_channel' });
  for (const bad of [['x', '1'], [TOKEN, 'abc'], [TOKEN, ''], ['', '1']]) assert.throws(() => credentials(...bad), /Chat ID|토큰/);
  assert.throws(() => buildRequest({ token: TOKEN, chatID: '1' }, ''), /length|길이/);
  assert.throws(() => buildRequest({ token: TOKEN, chatID: '1' }, 'x'.repeat(4097)), /length|길이/);
  const { url, init } = buildRequest({ token: TOKEN, chatID: '1' }, 'hello');
  assert.equal(url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.equal(init.redirect, 'error');
  assert.deepEqual(JSON.parse(init.body), { chat_id: '1', text: 'hello' });
});

test('telegram send maps failures to user messages without leaking the token', async () => {
  setLanguage('en');
  const creds = { token: TOKEN, chatID: '1' };
  const reply = (status, body) => async () => ({ status, json: async () => body });
  await send(creds, 'hi', reply(200, { ok: true }));
  await assert.rejects(send(creds, 'hi', reply(401, { ok: false, error_code: 401 })), /rejected the bot token/);
  await assert.rejects(send(creds, 'hi', reply(403, { ok: false, error_code: 403 })), /Chat ID/);
  await assert.rejects(send(creds, 'hi', reply(429, { ok: false, error_code: 429 })), /rate limit/);
  await assert.rejects(send(creds, 'hi', reply(500, null)), /HTTP 500/);
  await assert.rejects(send(creds, 'hi', async () => { throw new Error(`failed https://api.telegram.org/bot${TOKEN}/sendMessage`); }), (error) => {
    assert.match(error.message, /Could not connect/);
    assert.ok(!error.message.includes(TOKEN));
    return true;
  });
});

test('telegram store round-trips through the (fake) OS secure storage', async () => {
  setLanguage('en');
  const file = path.join(tmp(), 'telegram.bin');
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s.split('').reverse().join('')), decryptString: (b) => b.toString().split('').reverse().join('') };
  const store = new TelegramStore(file, safe);
  assert.equal(await store.stored(), null);
  await assert.rejects(store.send('x'), /Save your Telegram/);
  await store.save(TOKEN, '42');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(TOKEN), 'plain token must not be on disk');
  assert.deepEqual(await store.stored(), { token: TOKEN, chatID: '42' });
  await store.remove();
  assert.equal(await store.stored(), null);
  const locked = new TelegramStore(file, { ...safe, isEncryptionAvailable: () => false });
  await assert.rejects(locked.save(TOKEN, '42'), /credential store/);
});

test('files: UTF-8 only, size limited, safe names', async () => {
  setLanguage('en');
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'ok.csv'), '날짜,가격\n2024-01-02,10\n');
  assert.match(await readTextFile(path.join(dir, 'ok.csv')), /^날짜,가격/);
  fs.writeFileSync(path.join(dir, 'bad.csv'), Buffer.from([0xff, 0xfe, 0xfa]));
  await assert.rejects(readTextFile(path.join(dir, 'bad.csv')), /UTF-8/);
  await assert.rejects(readTextFile(path.join(dir, 'missing.csv')), /UTF-8/);
  await assert.rejects(readTextFile(dir), /UTF-8/);
  assert.equal(safeFileName('a/b\\c:d*e?.csv', 'x.csv'), 'a-b-c-d-e-.csv');
  assert.equal(safeFileName(undefined, 'x.csv'), 'x.csv');
  assert.equal(safeFileName('a'.repeat(500), 'x').length, 120);
});

test('inbox lists valid drafts only and dismisses by uuid', async () => {
  const dir = tmp();
  const id = '3b0f9b6e-2f0a-4a11-9a3e-5d1d8d0c1a11';
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ symbol: 'AAPL', price: 1 }));
  fs.writeFileSync(path.join(dir, 'not-a-uuid.json'), '{}');
  fs.writeFileSync(path.join(dir, '4b0f9b6e-2f0a-4a11-9a3e-5d1d8d0c1a11.json'), 'x'.repeat(5000));
  fs.writeFileSync(path.join(dir, '5b0f9b6e-2f0a-4a11-9a3e-5d1d8d0c1a11.json'), '[1]');
  assert.deepEqual(await listDrafts(dir), [{ symbol: 'AAPL', price: 1, id }]);
  await assert.rejects(dismissDraft(dir, '../x'), /Invalid/);
  await dismissDraft(dir, id);
  assert.deepEqual(await listDrafts(dir), []);
  assert.deepEqual(await listDrafts(path.join(dir, 'nope')), []);
});

test('backtest runner: request/response through files, lang forwarded, failures reported', async () => {
  setLanguage('en');
  const dir = tmp();
  const worker = path.join(dir, 'worker.js');
  fs.writeFileSync(worker, `
    const fs = require('node:fs');
    const request = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (request.path === '/fail') { console.error('boom'); process.exit(3); }
    process.stdout.write(JSON.stringify({ status: 200, body: { lang: request.lang, utf8: '한글', data: process.env.FUNNEST_BACKTEST_DATA, enc: process.env.PYTHONUTF8 } }));
  `);
  const dataDirectory = path.join(dir, 'data');
  const options = { executable: process.execPath, args: [worker], dataDirectory };
  const ok = await runBacktest({ action: 'backtest', path: '/x', lang: 'ko-KR' }, options);
  assert.deepEqual(ok, { status: 200, body: { lang: 'ko', utf8: '한글', data: dataDirectory, enc: '1' } });
  assert.equal((await runBacktest({ path: '/x' }, { ...options, fallbackLang: 'ko_KR' })).body.lang, 'ko');
  assert.equal((await runBacktest({ path: '/x' }, options)).body.lang, 'en');
  await assert.rejects(runBacktest({ path: '/fail' }, options), /failed to run.*boom/s);
  await assert.rejects(runBacktest({ path: '/x', body: 'x'.repeat(10_000_001) }, options), /too large/);
  await assert.rejects(runBacktest({ path: '/x' }, { ...options, timeoutMs: 1, args: ['-e', 'setTimeout(()=>{},5000)'] }), /failed to run/);
});
