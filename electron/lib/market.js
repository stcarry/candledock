'use strict';
// The fixed-provider market proxy (Yahoo, Binance, Hyperliquid) is the same module the dev server uses.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let loaded;
const load = (serverDir) => (loaded ??= import(pathToFileURL(path.join(serverDir, 'market-api.mjs')).href));

/** Same contract as the macOS shell: {status, body}; any failure is a 502 with an error message. */
async function fetchMarket(serverDir, requestPath) {
  try {
    if (typeof requestPath !== 'string') throw new Error('Invalid request');
    const { fetchMarket: fetchFromProviders } = await load(serverDir);
    return await fetchFromProviders(requestPath);
  } catch (error) {
    return { status: 502, body: { error: String(error?.message ?? error) } };
  }
}

module.exports = { fetchMarket };
