'use strict';
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setLanguage, tr } = require('./lib/l10n');
const { UserError } = require('./lib/errors');
const { isTrustedSender, isTrustedUrl } = require('./lib/guard');
const { TelegramStore } = require('./lib/telegram');
const { readTextFile, safeFileName } = require('./lib/files');
const { listDrafts, dismissDraft } = require('./lib/inbox');
const { runBacktest, terminateAll } = require('./lib/backtest');
const { fetchMarket } = require('./lib/market');
const { runSmoke } = require('./lib/smoke');

const argAfter = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const SMOKE = process.argv.includes('--smoke-test');

app.setName('CandleDock');
app.setAppUserModelId('org.candledock.desktop');
// One data folder per user: %APPDATA%\CandleDock on Windows (the MCP server writes alert drafts there too).
app.setPath('userData', SMOKE ? fs.mkdtempSync(path.join(os.tmpdir(), 'candledock-smoke-')) : path.join(app.getPath('appData'), 'CandleDock'));

const RES = process.env.CANDLEDOCK_RESOURCES || (app.isPackaged ? process.resourcesPath : path.join(__dirname, '.stage'));
const WEB = path.join(RES, 'Web');
const SERVER = path.join(RES, 'server');
const WORKER = path.join(RES, 'Backtest', process.platform === 'win32' ? 'BacktestWorker.exe' : 'BacktestWorker');
const bridgeSource = () => { try { return fs.readFileSync(path.join(RES, 'bridge.js'), 'utf8'); } catch { return ''; } };

let chartWindow = null;
let practiceWindow = null;
let backtestWindow = null;
let pendingReview = null;
let telegram = null;
const inits = new Map();

const messageOf = (error) => String(error?.message ?? error);
const permission = () => (Notification.isSupported() ? 'granted' : 'denied');

function externalLink(url) {
  if (/^https:\/\//i.test(url)) shell.openExternal(url);
}

function createWindow({ title, width, height, minWidth, minHeight, file, init }) {
  const win = new BrowserWindow({
    title, width, height, minWidth, minHeight, show: false, backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: SMOKE || !app.isPackaged },
  });
  const id = win.webContents.id;
  inits.set(id, { bridge: bridgeSource(), permission: permission(), selfTest: SMOKE, ...init });
  win.on('closed', () => inits.delete(id));
  win.once('ready-to-show', () => win.show());
  win.setMenuBarVisibility(true);
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url, WEB)) { event.preventDefault(); externalLink(url); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { externalLink(url); return { action: 'deny' }; });
  win.loadFile(path.join(WEB, file));
  return win;
}

function workArea() {
  const { screen } = require('electron');
  return screen.getPrimaryDisplay().workAreaSize;
}

function showChart() {
  if (chartWindow && !chartWindow.isDestroyed()) { if (chartWindow.isMinimized()) chartWindow.restore(); chartWindow.focus(); return chartWindow; }
  const area = workArea();
  chartWindow = createWindow({ title: 'CandleDock', width: Math.min(1440, area.width - 40), height: Math.min(1000, area.height - 60), minWidth: 800, minHeight: 600, file: 'index.html', init: {} });
  chartWindow.webContents.on('did-finish-load', deliverReview);
  chartWindow.on('closed', () => { chartWindow = null; });
  return chartWindow;
}

function openPractice(symbol, resolution) {
  if (practiceWindow && !practiceWindow.isDestroyed()) { practiceWindow.focus(); return; }
  const area = workArea();
  practiceWindow = createWindow({
    title: tr('CandleDock · 가상매매', 'CandleDock · Paper Trading'), width: Math.min(1460, area.width - 40), height: Math.min(1000, area.height - 50), minWidth: 820, minHeight: 620, file: 'index.html',
    init: { practice: { symbol: typeof symbol === 'string' ? symbol : 'BINANCE-PERP:BTCUSDT', resolution: typeof resolution === 'string' ? resolution : '15' } },
  });
  practiceWindow.on('closed', () => { practiceWindow = null; });
}

function showBacktest() {
  if (backtestWindow && !backtestWindow.isDestroyed()) { backtestWindow.focus(); return backtestWindow; }
  const area = workArea();
  backtestWindow = createWindow({ title: tr('CandleDock · 백테스트', 'CandleDock · Backtest'), width: Math.min(1360, area.width - 40), height: Math.min(960, area.height - 50), minWidth: 900, minHeight: 650, file: path.join('backtest', 'general.html'), init: {} });
  backtestWindow.on('closed', () => { backtestWindow = null; });
  return backtestWindow;
}

function deliverReview() {
  const win = chartWindow;
  if (!pendingReview || !win || win.isDestroyed() || win.webContents.isLoading()) return;
  const json = pendingReview;
  win.webContents
    .executeJavaScript(`typeof window.receiveLegacyBacktest==='function' ? (void window.receiveLegacyBacktest(${json}), true) : false`)
    .then((delivered) => { if (delivered === true && pendingReview === json) pendingReview = null; })
    .catch(() => {});
}

const parentOf = (event) => BrowserWindow.fromWebContents(event.sender) ?? undefined;

async function handle(body, event) {
  switch (body.action) {
    case 'openPractice': openPractice(body.symbol, body.resolution); return true;
    case 'openBacktest': showBacktest(); return true;
    case 'openChart': showChart(); return true;
    case 'backtest':
      if (!fs.existsSync(WORKER)) throw new UserError(tr('백테스트 엔진을 찾지 못했습니다.', 'The backtest engine was not found.'));
      return runBacktest(body, { executable: WORKER, dataDirectory: path.join(app.getPath('userData'), 'Backtest'), fallbackLang: app.getLocale() });
    case 'reviewBacktest': {
      if (!body.result || typeof body.result !== 'object') throw new UserError('Invalid request.');
      const json = JSON.stringify(body.result);
      if (json.length > 50_000_000) throw new UserError('Invalid request.');
      const wasReady = Boolean(chartWindow && !chartWindow.isDestroyed());
      pendingReview = json;
      showChart();
      if (wasReady) deliverReview();
      return true;
    }
    case 'exportFile': {
      if (typeof body.data !== 'string' || body.data.length > 40_000_000) throw new UserError('Invalid request.');
      const target = await dialog.showSaveDialog(parentOf(event), { defaultPath: safeFileName(body.name, 'backtest.csv') });
      if (target.canceled || !target.filePath) return false;
      await fsp.writeFile(target.filePath, Buffer.from(body.data, 'base64'));
      return true;
    }
    case 'market': return fetchMarket(SERVER, body.path);
    case 'requestPermission': return permission();
    case 'readFile': {
      const picked = await dialog.showOpenDialog(parentOf(event), { properties: ['openFile'], filters: [{ name: 'CSV / JSON / Text', extensions: ['csv', 'json', 'txt'] }, { name: '*', extensions: ['*'] }] });
      if (picked.canceled || !picked.filePaths[0]) return null;
      return { name: path.basename(picked.filePaths[0]), text: await readTextFile(picked.filePaths[0]) };
    }
    case 'saveFile': {
      if (typeof body.content !== 'string' || Buffer.byteLength(body.content) > 5_000_000) throw new UserError('Invalid request.');
      const target = await dialog.showSaveDialog(parentOf(event), { defaultPath: safeFileName(body.name, 'practice.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
      if (target.canceled || !target.filePath) return false;
      await fsp.writeFile(target.filePath, body.content, 'utf8');
      return true;
    }
    case 'telegramInbox':
    case 'telegramInboxDismiss': {
      if (event.sender !== chartWindow?.webContents || SMOKE) return [];
      const folder = path.join(app.getPath('userData'), 'MCP Alerts');
      if (body.action === 'telegramInboxDismiss') { await dismissDraft(folder, body.id); return true; }
      return listDrafts(folder);
    }
    case 'telegramStatus':
    case 'telegramSave':
    case 'telegramRemove':
    case 'telegramSend': {
      if (event.sender !== chartWindow?.webContents) throw new UserError('Invalid request.');
      telegram ??= new TelegramStore(path.join(app.getPath('userData'), 'telegram.bin'), safeStorage);
      if (body.action === 'telegramStatus') return (await telegram.stored()) !== null;
      if (body.action === 'telegramSave') { await telegram.save(body.token, body.chatID); return true; }
      if (body.action === 'telegramRemove') { await telegram.remove(); return true; }
      await telegram.send(body.text);
      return true;
    }
    case 'notify': {
      if (permission() !== 'granted') return false;
      new Notification({ title: String(body.title ?? 'CandleDock').slice(0, 160), body: String(body.body ?? '').slice(0, 2000) }).show();
      return true;
    }
    default: throw new UserError(tr('지원하지 않는 앱 요청입니다.', 'Unsupported app request.'));
  }
}

ipcMain.on('desktop:init', (event) => { event.returnValue = inits.get(event.sender.id) ?? {}; });
ipcMain.handle('desktop', async (event, body) => {
  try {
    if (!isTrustedSender(event, WEB)) throw new UserError(tr('앱 내부 요청만 허용됩니다.', 'Only in-app requests are allowed.'));
    if (!body || typeof body !== 'object' || typeof body.action !== 'string') throw new UserError('Invalid request.');
    return await handle(body, event);
  } catch (error) {
    if (body?.action === 'market') return { status: 502, body: { error: messageOf(error) } };
    return { __desktopError: messageOf(error) };
  }
});

function buildMenu() {
  const template = [
    { label: 'CandleDock', submenu: [{ role: 'about', label: tr('CandleDock 정보', 'About CandleDock') }, { type: 'separator' }, { role: 'quit', label: tr('CandleDock 종료', 'Quit CandleDock') }] },
    { label: tr('편집', 'Edit'), submenu: [{ role: 'undo', label: tr('실행 취소', 'Undo') }, { type: 'separator' }, { role: 'cut', label: tr('잘라내기', 'Cut') }, { role: 'copy', label: tr('복사', 'Copy') }, { role: 'paste', label: tr('붙여넣기', 'Paste') }, { role: 'selectAll', label: tr('모두 선택', 'Select All') }] },
    {
      label: tr('보기', 'View'),
      submenu: [
        { label: tr('가상매매 전용 창', 'Paper Trading Window'), click: () => openPractice() },
        { label: tr('백테스트 전용 창', 'Backtest Window'), accelerator: 'CmdOrCtrl+B', click: () => showBacktest() },
        { label: tr('차트 창', 'Chart Window'), accelerator: 'CmdOrCtrl+N', click: () => showChart() },
        { type: 'separator' },
        { label: tr('새로고침', 'Reload'), accelerator: 'CmdOrCtrl+R', click: (_item, win) => win?.webContents.reload() },
        { role: 'togglefullscreen', label: tr('전체 화면', 'Toggle Full Screen') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (chartWindow) { if (chartWindow.isMinimized()) chartWindow.restore(); chartWindow.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', terminateAll);
  app.whenReady().then(async () => {
    setLanguage(app.getLocale());
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    buildMenu();
    const startup = process.argv.includes('--backtest-only') ? showBacktest() : showChart();
    if (SMOKE) {
      await runSmoke({
        chart: startup,
        openBacktest: showBacktest,
        workerAvailable: fs.existsSync(WORKER),
        web: pathToFileURL(WEB).href,
        report: argAfter('--report'),
        screenshots: argAfter('--screenshots'),
        exit: (code) => app.exit(code),
      });
    }
  });
}
