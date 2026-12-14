'use strict';
const fs = require('node:fs/promises');
const { tr } = require('./l10n');
const { UserError } = require('./errors');

const TOKEN = /^[0-9]{5,20}:[A-Za-z0-9_-]{20,100}$/;
const CHAT_ID = /^(?:-?[0-9]{1,20}|@[A-Za-z0-9_]{5,32})$/;

const messages = {
  invalidCredentials: () => tr('봇 토큰과 Chat ID 형식을 확인해주세요.', 'Check the bot token and Chat ID format.'),
  missing: () => tr('텔레그램 연결 정보를 먼저 저장해주세요.', 'Save your Telegram connection details first.'),
  keychain: () => tr('시스템 보안 저장소에서 텔레그램 설정을 읽거나 저장하지 못했습니다.', 'Could not read or save Telegram settings in the system credential store.'),
  network: () => tr('텔레그램에 연결하지 못했습니다. 인터넷 연결을 확인해주세요.', 'Could not connect to Telegram. Check your internet connection.'),
  invalidMessage: () => tr('보낼 메시지의 길이를 확인해주세요.', 'Check the length of the message to send.'),
  rejected: (code) => {
    if (code === 401) return tr('텔레그램이 봇 토큰을 거부했습니다.', 'Telegram rejected the bot token.');
    if (code === 400 || code === 403) return tr('텔레그램이 전송을 거부했습니다. Chat ID와 봇의 채팅방 권한을 확인해주세요.', "Telegram rejected the message. Check the Chat ID and the bot's permissions in the chat.");
    if (code === 429) return tr('텔레그램 전송 한도에 도달했습니다. 잠시 뒤 다시 시도해주세요.', 'Telegram rate limit reached. Please try again shortly.');
    return tr(`텔레그램 전송 실패 (HTTP ${code}).`, `Telegram send failed (HTTP ${code}).`);
  },
};
const fail = (key, ...args) => new UserError(messages[key](...args), key);

function credentials(token, chatID) {
  const checked = { token: String(token ?? '').trim(), chatID: String(chatID ?? '').trim() };
  if (!TOKEN.test(checked.token) || !CHAT_ID.test(checked.chatID)) throw fail('invalidCredentials');
  return checked;
}

/** Validates again at the outbound boundary, including values decoded from the secure store. */
function buildRequest(stored, text) {
  if (typeof text !== 'string' || !text || text.length > 4096) throw fail('invalidMessage');
  const { token, chatID } = credentials(stored.token, stored.chatID);
  return {
    url: `https://api.telegram.org/bot${token}/sendMessage`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatID, text }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    },
  };
}

async function send(stored, text, fetchImpl = fetch) {
  const { url, init } = buildRequest(stored, text);
  let response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    // A fetch error can contain the token-bearing URL: never surface it.
    throw fail('network');
  }
  const payload = await response.json().catch(() => null);
  if (response.status !== 200 || payload?.ok !== true) throw fail('rejected', payload?.error_code ?? response.status);
}

/** Credentials live encrypted with the OS (DPAPI on Windows, Keychain on macOS) in one file. */
class TelegramStore {
  constructor(file, safeStorage) {
    this.file = file;
    this.safe = safeStorage;
  }
  #ready() {
    if (!this.safe.isEncryptionAvailable()) throw fail('keychain');
  }
  async save(token, chatID) {
    const checked = credentials(token, chatID);
    this.#ready();
    try {
      await fs.writeFile(this.file, this.safe.encryptString(JSON.stringify(checked)), { mode: 0o600 });
    } catch {
      throw fail('keychain');
    }
  }
  async stored() {
    let data;
    try {
      data = await fs.readFile(this.file);
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw fail('keychain');
    }
    this.#ready();
    try {
      const parsed = JSON.parse(this.safe.decryptString(data));
      return credentials(parsed.token, parsed.chatID);
    } catch {
      throw fail('keychain');
    }
  }
  async remove() {
    try {
      await fs.rm(this.file, { force: true });
    } catch {
      throw fail('keychain');
    }
  }
  async send(text, fetchImpl) {
    const stored = await this.stored();
    if (!stored) throw fail('missing');
    await send(stored, text, fetchImpl);
  }
}

module.exports = { TelegramStore, credentials, buildRequest, send };
