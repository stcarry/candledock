'use strict';
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

/** Only the app's own bundled pages (file:// under the resources folder, top frame) may talk to the shell. */
function isTrustedUrl(url, resourcesDir) {
  try {
    const target = new URL(url);
    if (target.protocol !== 'file:') return false;
    const file = norm(path.resolve(fileURLToPath(target)));
    const root = norm(path.resolve(resourcesDir)) + path.sep;
    return file.startsWith(root);
  } catch {
    return false;
  }
}

function isTrustedSender(event, resourcesDir) {
  const frame = event.senderFrame;
  return Boolean(frame) && frame === event.sender.mainFrame && isTrustedUrl(frame.url, resourcesDir);
}

module.exports = { isTrustedUrl, isTrustedSender };
