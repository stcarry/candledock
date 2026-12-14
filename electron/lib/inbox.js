'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { UserError } = require('./errors');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Alert drafts written by the local MCP server: small JSON files named by UUID. */
async function listDrafts(folder) {
  let names;
  try {
    names = (await fs.readdir(folder)).sort();
  } catch {
    return [];
  }
  const drafts = [];
  for (const name of names.slice(0, 48)) {
    const id = path.basename(name, '.json');
    if (path.extname(name) !== '.json' || !UUID.test(id)) continue;
    const file = path.join(folder, name);
    try {
      const info = await fs.lstat(file);
      if (!info.isFile() || info.isSymbolicLink() || info.size > 4096) continue;
      const draft = JSON.parse(await fs.readFile(file, 'utf8'));
      if (draft && typeof draft === 'object' && !Array.isArray(draft)) drafts.push({ ...draft, id });
    } catch { /* skip unreadable drafts */ }
  }
  return drafts;
}

async function dismissDraft(folder, id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new UserError('Invalid request.', 'invalid');
  await fs.rm(path.join(folder, `${id}.json`), { force: true });
}

module.exports = { listDrafts, dismissDraft };
