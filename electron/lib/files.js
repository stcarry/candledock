'use strict';
const fs = require('node:fs/promises');
const { tr } = require('./l10n');
const { UserError } = require('./errors');

const LIMIT = 10_000_000;
const notUtf8 = () => new UserError(tr('UTF-8 CSV/JSON 파일을 선택해주세요 (최대10MB).', 'Please choose a UTF-8 CSV/JSON file (max 10 MB).'), 'import');

async function readTextFile(file) {
  const stat = await fs.stat(file).catch(() => null);
  if (!stat?.isFile() || stat.size > LIMIT) throw notUtf8();
  const data = await fs.readFile(file);
  if (data.length > LIMIT) throw notUtf8();
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    throw notUtf8();
  }
}

/** A file name that is valid on Windows and macOS, at most 120 characters. */
const safeFileName = (name, fallback) => String(name ?? fallback).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 120) || fallback;

module.exports = { readTextFile, safeFileName, LIMIT };
