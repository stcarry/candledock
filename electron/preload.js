'use strict';
// Gives the bundled pages the same `window.webkit.messageHandlers.desktop` bridge the macOS shell has,
// so apps/desktop/bridge.js and apps/backtest/integration.js run unchanged on Windows.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

const init = ipcRenderer.sendSync('desktop:init') || {};

contextBridge.exposeInMainWorld('webkit', {
  messageHandlers: {
    desktop: {
      async postMessage(message) {
        const result = await ipcRenderer.invoke('desktop', message);
        if (result && typeof result === 'object' && '__desktopError' in result) throw new Error(String(result.__desktopError));
        return result;
      },
    },
  },
});

webFrame.executeJavaScript([
  `window.__funnestPermission = ${JSON.stringify(init.permission ?? 'default')};`,
  `window.__funnestSelfTest = ${init.selfTest === true};`,
  init.practice ? `window.__funnestPracticeWindow = ${JSON.stringify(init.practice)};` : '',
  init.bridge ?? '',
].join('\n'));
