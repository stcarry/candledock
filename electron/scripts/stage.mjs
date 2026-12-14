// Assembles everything the desktop shell loads at run time into electron/.stage (copied next to the
// executable by electron-builder as `resources/`): the web app, the bundled backtest pages (ko + en),
// the market proxy modules, bridge.js, licenses and, optionally, the PyInstaller backtest worker.
//
//   node electron/scripts/stage.mjs [--python <exe>] [--worker-dir <dir> | --skip-worker] [--skip-vite]
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ELECTRON = resolve(HERE, '..');
const ROOT = resolve(ELECTRON, '..');
const STAGE = join(ELECTRON, '.stage');
const CACHE = join(ELECTRON, '.cache');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const python = value('--python') ?? process.env.FUNNEST_BUILD_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

function run(command, argv, options = {}) {
  console.log(`> ${command} ${argv.join(' ')}`);
  const result = spawnSync(command, argv, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' && /^pnpm/.test(command), ...options });
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

rmSync(STAGE, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });
mkdirSync(CACHE, { recursive: true });

// 1. Web app (same single-file bundle the macOS app loads from disk).
if (!flag('--skip-vite')) run('pnpm', ['--filter', 'playground', 'exec', 'vite', 'build', '--config', 'vite.desktop.config.ts']);
const dist = join(ROOT, 'apps/playground/dist-desktop');
if (!existsSync(join(dist, 'app.js'))) throw new Error('apps/playground/dist-desktop/app.js is missing: run without --skip-vite');
const web = join(STAGE, 'Web');
cpSync(dist, web, { recursive: true });
let html = readFileSync(join(ROOT, 'apps/playground/index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="/src/style.css" />', '<link rel="stylesheet" href="app.css" />')
  .replace('<script type="module" src="/src/main.ts"></script>', '<script src="app.js"></script>')
  .replaceAll('/candledock-icon.png', 'candledock-icon.png');
writeFileSync(join(web, 'index.html'), html);
// Demo symbol logos are other companies' trademarks (scripts/fetch-logos.mjs): never ship them.
rmSync(join(web, 'logos'), { recursive: true, force: true });

// 2. Backtest pages, rendered once per language (the page redirects to the stored language).
const env = { ...process.env, MPLCONFIGDIR: join(CACHE, 'matplotlib'), FUNNEST_BACKTEST_DATA: join(CACHE, 'data'), PYTHONUTF8: '1' };
run(python, ['apps/backtest/worker.py', '--build-web', join(web, 'backtest'), 'ko'], { env });
run(python, ['apps/backtest/worker.py', '--build-web', join(web, 'backtest-en'), 'en'], { env });

// 3. Backtest worker (PyInstaller one-folder app), unless a prebuilt one is supplied.
const workerTarget = join(STAGE, 'Backtest');
if (value('--worker-dir')) {
  cpSync(resolve(value('--worker-dir')), workerTarget, { recursive: true });
} else if (!flag('--skip-worker')) {
  const legacySource = join(CACHE, 'legacy-source');
  rmSync(legacySource, { recursive: true, force: true });
  cpSync(join(ROOT, 'apps/backtest/legacy'), legacySource, {
    recursive: true,
    filter: (src) => !/(__pycache__|portfolios\.json|dashboard_history\.json|[\\/]\.env)/.test(src),
  });
  const dist = join(CACHE, 'python-dist');
  run(python, [
    '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--name', 'BacktestWorker',
    '--distpath', dist, '--workpath', join(CACHE, 'python-build'), '--specpath', CACHE,
    '--paths', join(ROOT, 'apps/backtest/legacy'),
    '--add-data', `${legacySource}${delimiter}legacy`,
    '--add-data', `${join(ROOT, 'apps/backtest/integration.js')}${delimiter}.`,
    '--collect-submodules', 'strategies', '--collect-submodules', 'data', '--collect-submodules', 'utils',
    '--hidden-import', 'app', '--hidden-import', 'jinja2', '--hidden-import', 'multipart',
    '--hidden-import', 'data.us_fetcher', '--hidden-import', 'data.kr_fetcher', '--hidden-import', 'data.hyperliquid_fetcher',
    '--collect-all', 'pykrx', '--collect-data', 'yfinance',
    '--exclude-module', 'tkinter', '--exclude-module', 'IPython', '--exclude-module', 'pytest',
    join(ROOT, 'apps/backtest/worker.py'),
  ]);
  cpSync(join(dist, 'BacktestWorker'), workerTarget, { recursive: true });
}

// 4. Market proxy modules, bridge, licenses, sample data.
mkdirSync(join(STAGE, 'server'), { recursive: true });
for (const file of ['market-api.mjs', 'crypto-api.mjs']) cpSync(join(ROOT, 'apps/playground/server', file), join(STAGE, 'server', file));
cpSync(join(ROOT, 'apps/desktop/bridge.js'), join(STAGE, 'bridge.js'));
for (const file of ['LICENSE', 'NOTICE', 'MODIFICATIONS.md']) cpSync(join(ROOT, file), join(STAGE, file));
cpSync(join(ROOT, 'reference/trade-import-example.csv'), join(STAGE, 'trade-import-example.csv'));
const preact = join(ROOT, 'apps/playground/node_modules/preact/LICENSE');
if (existsSync(preact)) cpSync(preact, join(STAGE, 'PREACT-LICENSE'));
console.log(`Staged ${STAGE}`);
