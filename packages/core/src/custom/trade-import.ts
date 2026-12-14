export interface VisualFill {
  id: string;
  time: number;
  day?: string;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  fee: number;
  estimated: boolean;
  label?: string;
}

export interface ImportedDataset {
  symbol?: string;
  name: string;
  fills: VisualFill[];
  basis: 'execution' | 'daily-reference';
  notes: string[];
}

export interface TradeLeg {
  entry: VisualFill;
  exit: VisualFill;
  quantity: number;
  side: 'long' | 'short';
  grossPnl: number;
}

export interface OpenLot {
  entry: VisualFill;
  quantity: number;
  side: 'long' | 'short';
}

type Row = { values: Record<string, unknown>; number: number };
type Source = { rows: Row[]; symbol?: string | undefined; name?: string | undefined; daily?: boolean };
const MAX_ROWS = 100_000;
const MAX_BYTES = 10 * 1024 * 1024;
const key = (value: string): string => value.trim().toLowerCase().replace(/[\s_\-()]/g, '');
const fields = {
  time: ['time', 'timestamp', 'date', 'datetime', '날짜', '체결일시', '일시'],
  side: ['side', 'action', '매수매도', '매매동작', '거래구분'],
  price: ['price', 'executionprice', 'fillprice', '체결가', '체결가격', '가격'],
  quantity: ['quantity', 'qty', 'shares', '수량', '체결수량'],
  fee: ['fee', 'commission', '수수료'],
  label: ['label', 'reason', 'tag', '설명', '사유'],
  symbol: ['symbol', 'ticker', '종목', '종목코드'],
  close: ['close', '종가'],
  position: ['position', 'holdings', 'shares', 'qty', 'quantity', '보유수량'],
  buy: ['buyqty', 'buyquantity', '당일매수주', '당일매수'],
  sell: ['sellqty', 'sellquantity', '당일매도주', '당일매도'],
} as const;

function read(row: Row, field: keyof typeof fields): unknown {
  for (const name of fields[field]) {
    if (Object.hasOwn(row.values, name)) return row.values[name];
  }
  return undefined;
}

function has(row: Row, field: keyof typeof fields): boolean {
  return fields[field].some(name => Object.hasOwn(row.values, name));
}

function rowError(row: Row | number, message: string): never {
  throw new Error(`Row ${typeof row === 'number' ? row : row.number}: ${message}`);
}

function normalizedRow(value: unknown, number: number): Row {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) rowError(number, 'expected a trade record object');
  const values: Record<string, unknown> = Object.create(null);
  for (const [name, cell] of Object.entries(value)) {
    const normalized = key(name);
    if (Object.hasOwn(values, normalized)) rowError(number, `duplicate column ${name}`);
    values[normalized] = cell;
  }
  return { values, number };
}

function numberValue(value: unknown, row: Row, field: string, positive = true): number {
  let numeric: number;
  if (typeof value === 'number') numeric = value;
  else if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)
      && !/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) rowError(row, `${field} must be a finite ${positive ? 'positive ' : ''}number`);
    numeric = Number(raw.replace(/,/g, ''));
  } else rowError(row, `${field} is required and must be a number`);
  if (!Number.isFinite(numeric) || (positive && numeric <= 0)) rowError(row, `${field} must be a finite ${positive ? 'positive ' : ''}number`);
  return numeric;
}

function nonnegative(value: unknown, row: Row, field: string): number {
  const result = numberValue(value, row, field, false);
  if (result < 0) rowError(row, `${field} must be nonnegative`);
  return result;
}

function sideValue(value: unknown): VisualFill['side'] | undefined {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (['buy', 'b', '매수', '초기매수', '적립매수', '추가매수', '분할매수', '재매수', 'initial buy', 'recurring buy', 'add buy', 'scaled buy', 're-buy'].includes(text)) return 'buy';
  if (['sell', 's', '매도', '전량매도', '분할매도', '부분매도'].includes(text)) return 'sell';
  return undefined;
}

function symbolValue(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.trim().toUpperCase().replace(/^HL:/, 'HYPERLIQUID:');
}

function filenameSymbol(filename: string): string | undefined {
  const escaped = /(?:^|\/)backtest_daily_(.+)_\d{8}\.csv$/i.exec(filename)?.[1];
  if (!escaped) return undefined;
  // The legacy exporter replaces punctuation with underscores. Restore only
  // recognized exchange forms; arbitrary underscores cannot be decoded safely.
  const restored = escaped.replace(/^HL_([A-Z0-9]+)$/i, 'HL:$1').replace(/_(KS|KQ)$/i, '.$1');
  return symbolValue(restored);
}

function csvRows(text: string): Row[] {
  const records: { cells: string[]; number: number }[] = [];
  let cells: string[] = [], cell = '', quoted = false, closedQuote = false, line = 1, start = 1;
  const pushRecord = (): void => {
    cells.push(cell);
    if (cells.some(value => value.trim() !== '')) {
      records.push({ cells, number: start });
      if (records.length > MAX_ROWS + 1) throw new Error('Trade imports are limited to 100,000 data rows');
    }
    cells = []; cell = ''; closedQuote = false;
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closedQuote = true; }
      } else {
        cell += char;
        if (char === '\n' || (char === '\r' && text[i + 1] !== '\n')) line++;
      }
    } else if (char === ',') {
      cells.push(cell); cell = ''; closedQuote = false;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      pushRecord(); line++; start = line;
    } else if (closedQuote) {
      if (char !== ' ' && char !== '\t') rowError(start, 'unexpected character after closing quote');
    } else if (char === '"') {
      if (cell.trim() !== '') rowError(start, 'unexpected quote inside an unquoted field');
      cell = ''; quoted = true;
    } else cell += char;
  }
  if (quoted) rowError(start, 'unclosed quoted field');
  pushRecord();
  const header = records.shift();
  if (!header) throw new Error('No trade rows found in the file');
  const names = header.cells.map(key);
  if (new Set(names).size !== names.length || names.some(name => !name)) rowError(header.number, 'CSV headers must be nonempty and unique');
  return records.map(record => {
    if (record.cells.length !== names.length) rowError(record.number, `expected ${names.length} CSV columns, found ${record.cells.length}`);
    const values: Record<string, unknown> = Object.create(null);
    names.forEach((name, index) => { values[name] = record.cells[index]!; });
    return { values, number: record.number };
  });
}

function jsonSources(value: unknown): Source[] {
  let count = 0;
  const rows = (values: unknown[]): Row[] => {
    count += values.length;
    if (count > MAX_ROWS) throw new Error('Trade imports are limited to 100,000 data rows');
    return values.map((row, index) => normalizedRow(row, index + 1));
  };
  const source = (value: unknown): Source => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a trade dataset object');
    const data = value as Record<string, unknown>;
    const symbol = symbolValue(data.symbol ?? data.ticker);
    const name = typeof data.name === 'string' ? data.name : undefined;
    for (const field of ['trades', 'fills', 'transactions']) {
      const trades = data[field];
      if (trades !== undefined && !Array.isArray(trades)) throw new Error(`${field} must be an array of trade records`);
      if (Array.isArray(trades) && trades.length) return { rows: rows(trades), symbol, name };
    }
    const daily = data.daily_data ?? data.dailyData ?? data.daily;
    if (Array.isArray(daily) && daily.length) return { rows: rows(daily), symbol, name, daily: true };
    throw new Error('No trade records found. Export a trade CSV/JSON with time, side, execution price and quantity; equity summaries cannot supply executions.');
  };
  if (Array.isArray(value)) {
    if (!value.length) throw new Error('No trade records found');
    const first = value[0];
    if (first && typeof first === 'object' && ['trades', 'fills', 'daily_data', 'dailyData'].some(field => Object.hasOwn(first, field))) return value.map(source);
    return [{ rows: rows(value) }];
  }
  if (value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).results)) {
    return ((value as Record<string, unknown>).results as unknown[]).map(source);
  }
  return [source(value)];
}

// The formatter is reused for every row, keeping naive timestamp imports bounded.
function timeParser(timeZone: string): (value: unknown, row: Row) => Pick<VisualFill, 'time' | 'day'> {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
  } catch { throw new Error(`Unknown time zone: ${timeZone}`); }
  const partsAt = (time: number): number[] => {
    const parts = formatter.formatToParts(time);
    return ['year', 'month', 'day', 'hour', 'minute', 'second'].map(name => Number(parts.find(part => part.type === name)?.value));
  };
  const utc = (parts: number[]): number => {
    const date = new Date(0);
    date.setUTCFullYear(parts[0]!, parts[1]! - 1, parts[2]!);
    date.setUTCHours(parts[3] ?? 0, parts[4] ?? 0, parts[5] ?? 0, parts[6] ?? 0);
    return date.getTime();
  };
  const offsetCache = new Map<string, number[]>();
  return (value, row) => {
    const raw = typeof value === 'string' ? value.trim() : value;
    if (typeof raw === 'number' || (typeof raw === 'string' && /^\d{10}(?:\d{3})?$/.test(raw))) {
      const epoch = Number(raw);
      const time = Math.abs(epoch) < 100_000_000_000 ? epoch * 1000 : epoch;
      if (!Number.isFinite(time) || !Number.isFinite(new Date(time).getTime())) rowError(row, 'time must be a finite epoch in seconds or milliseconds');
      return { time };
    }
    if (typeof raw !== 'string') rowError(row, 'time/date is required');
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(raw);
    if (!match) rowError(row, `invalid time/date "${raw}"; use YYYY-MM-DD, ISO datetime or epoch`);
    const values = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 0), Number(match[5] ?? 0), Number(match[6] ?? 0), Number((match[7] ?? '').padEnd(3, '0'))];
    const naive = utc(values), check = new Date(naive);
    if (values[1]! < 1 || values[1]! > 12 || values[2]! < 1 || values[3]! > 23 || values[4]! > 59 || values[5]! > 59
      || check.getUTCFullYear() !== values[0] || check.getUTCMonth() + 1 !== values[1] || check.getUTCDate() !== values[2]) rowError(row, `invalid time/date "${raw}"`);
    const day = raw.slice(0, 10);
    if (match[4] === undefined) return { time: naive, day };
    if (match[8]) {
      const zone = match[8];
      if (zone.toUpperCase() === 'Z') return { time: naive };
      const offset = zone.slice(1).replace(':', '');
      const hours = Number(offset.slice(0, 2)), minutes = Number(offset.slice(2));
      if (hours > 23 || minutes > 59) rowError(row, 'invalid time zone offset');
      return { time: naive - (zone[0] === '+' ? 1 : -1) * (hours * 60 + minutes) * 60_000 };
    }
    if (timeZone === 'UTC') return { time: naive };
    let offsets = offsetCache.get(day);
    if (!offsets) {
      // Sample either side of a transition, including non-hour DST shifts.
      offsets = [...new Set([-2, -1, 0, 1, 2].map(days => {
        const probe = naive + days * 86_400_000;
        return utc(partsAt(probe)) - Math.floor(probe / 1000) * 1000;
      }))];
      offsetCache.set(day, offsets);
    }
    const candidates = offsets.map(offset => naive - offset).filter(time => partsAt(time).every((part, i) => part === values[i]));
    if (!candidates.length) rowError(row, `local time "${raw}" does not exist in ${timeZone}; use an explicit UTC offset`);
    if (candidates.length > 1) rowError(row, `local time "${raw}" is ambiguous in ${timeZone}; use an explicit UTC offset`);
    return { time: candidates[0]! };
  };
}

/** Parse executions or explicitly labelled daily close estimates; never infer fills from equity. */
export function parseTradeFile(text: string, filename = 'Imported trades', options: { timeZone?: string } = {}): ImportedDataset[] {
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).byteLength > MAX_BYTES) throw new Error('Trade file size must not exceed 10 MB');
  const content = text.replace(/^\uFEFF/, '').trim();
  if (!content) throw new Error('No trade records found in the file');
  let sources: Source[];
  if (/^[\[{]/.test(content)) {
    let parsed: unknown;
    try { parsed = JSON.parse(content); } catch { throw new Error('Invalid JSON trade file'); }
    sources = jsonSources(parsed);
  } else sources = [{ rows: csvRows(content) }];
  const parseTime = timeParser(options.timeZone ?? 'UTC');
  const datasets: ImportedDataset[] = [];
  let id = 0;
  for (const source of sources) {
    const groups = new Map<string, { dataset: ImportedDataset; previousPosition: number | undefined }>();
    for (const row of source.rows) {
      const symbol = symbolValue(read(row, 'symbol')) ?? source.symbol ?? filenameSymbol(filename);
      const groupKey = symbol ?? '';
      let group = groups.get(groupKey);
      const daily = source.daily || (!has(row, 'price') && has(row, 'close') && (has(row, 'buy') || has(row, 'sell') || has(row, 'position')));
      if (!group) {
        const dataset: ImportedDataset = {
          ...(symbol ? { symbol } : {}), name: source.name || symbol || filename,
          fills: [], basis: daily ? 'daily-reference' : 'execution',
          notes: daily ? ['Estimated daily-reference fills use the daily close (종가), not actual execution prices. Intraday execution order is unavailable.'] : [],
        };
        group = { dataset, previousPosition: undefined }; groups.set(groupKey, group); datasets.push(dataset);
      }
      if ((group.dataset.basis === 'daily-reference') !== Boolean(daily)) rowError(row, 'cannot mix daily estimates and execution rows in one symbol dataset');
      const add = (side: VisualFill['side'], price: number, quantity: number, timestamp: Pick<VisualFill, 'time' | 'day'>, estimated: boolean): void => {
        const feeRaw = read(row, 'fee');
        const fee = feeRaw === undefined || feeRaw === '' ? 0 : nonnegative(feeRaw, row, 'fee');
        const labelRaw = read(row, 'label');
        const label = typeof labelRaw === 'string' && labelRaw.trim() ? labelRaw.trim() : undefined;
        group.dataset.fills.push({ id: `import-${++id}`, ...timestamp, side, price, quantity, fee, estimated,
          ...(estimated ? { label: `Daily close estimate${label ? ` · ${label}` : ''}` } : label ? { label } : {}),
        });
      };
      if (!daily) {
        if (!has(row, 'side') || !has(row, 'price') || !has(row, 'quantity')) rowError(row, 'trade CSV/JSON requires time, side, execution price and quantity; equity summaries are not trade records');
        const side = sideValue(read(row, 'side'));
        if (!side) rowError(row, 'side must be BUY/SELL or 매수/매도');
        add(side, numberValue(read(row, 'price'), row, 'price'), numberValue(read(row, 'quantity'), row, 'quantity'), parseTime(read(row, 'time'), row), false);
        continue;
      }
      const timestamp = parseTime(read(row, 'time'), row);
      const close = numberValue(read(row, 'close'), row, 'close price');
      const position = has(row, 'position') ? numberValue(read(row, 'position'), row, 'position quantity', false) : undefined;
      if (has(row, 'buy') || has(row, 'sell')) {
        const buyRaw = read(row, 'buy'), sellRaw = read(row, 'sell');
        const buy = buyRaw === undefined || buyRaw === '' ? 0 : nonnegative(buyRaw, row, 'buy quantity');
        const sell = sellRaw === undefined || sellRaw === '' ? 0 : nonnegative(sellRaw, row, 'sell quantity');
        if (buy > 0) add('buy', close, buy, timestamp, true);
        if (sell > 0) add('sell', close, sell, timestamp, true);
      } else {
        const side = sideValue(read(row, 'side'));
        if (position === undefined) rowError(row, 'daily rows need explicit buy/sell quantities; export trade CSV/JSON');
        const previous = group.previousPosition;
        if (side) {
          if (previous === undefined) rowError(row, 'previous position is unknown; export trade CSV/JSON with explicit trade quantities');
          const delta = position - previous;
          if ((side === 'buy' && delta <= 0) || (side === 'sell' && delta >= 0)) rowError(row, 'action and position change disagree; export trade CSV/JSON');
          add(side, close, Math.abs(delta), timestamp, true);
        } else if (previous !== undefined && position !== previous) rowError(row, 'position changed without a clear BUY/SELL action; export trade CSV/JSON');
      }
      group.previousPosition = position;
    }
  }
  if (!datasets.length || datasets.some(dataset => !dataset.fills.length)) throw new Error('No trade fills found for a dataset. Export trade CSV/JSON with explicit buy/sell quantities.');
  return datasets;
}

/** Match chronological fills FIFO, preserving source order for equal timestamps. */
export function matchTradeLots(fills: readonly VisualFill[], options: { longOnly?: boolean } = {}): { closed: TradeLeg[]; open: OpenLot[] } {
  const closed: TradeLeg[] = [], lots: OpenLot[] = [];
  let head = 0;
  const ordered = fills.map((entry, index) => ({ entry, index })).sort((a, b) => a.entry.time - b.entry.time || a.index - b.index);
  for (const { entry } of ordered) {
    if (!Number.isFinite(entry.time) || !Number.isFinite(entry.price) || entry.price <= 0 || !Number.isFinite(entry.quantity) || entry.quantity <= 0) throw new Error(`Invalid fill ${entry.id}: time, positive price and quantity must be finite`);
    const side = entry.side === 'buy' ? 'long' : 'short';
    let remaining = entry.quantity;
    while (remaining > 0 && head < lots.length && lots[head]!.side !== side) {
      const lot = lots[head]!;
      const quantity = Math.min(lot.quantity, remaining);
      closed.push({ entry: lot.entry, exit: entry, quantity, side: lot.side,
        grossPnl: (entry.price - lot.entry.price) * quantity * (lot.side === 'long' ? 1 : -1),
      });
      const tolerance = Number.EPSILON * 4 * Math.max(lot.quantity, remaining);
      lot.quantity -= quantity; remaining -= quantity;
      if (lot.quantity <= tolerance) head++;
      if (remaining <= tolerance) remaining = 0;
    }
    if (remaining > 0 && !(options.longOnly && side === 'short')) lots.push({ entry, quantity: remaining, side });
  }
  return { closed, open: lots.slice(head) };
}
