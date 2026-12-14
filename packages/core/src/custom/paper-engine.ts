import { msg } from './messages.js';
import type { Bar } from '../types.js';
import { pineEma } from './strategies.js';

export type TargetPosition = -1 | 0 | 1;
export type Operand = { kind: 'close' } | { kind: 'sma' | 'ema' | 'rsi'; period: number }
  | { kind: 'constant'; value: number };
export interface Rule { left: Operand; op: 'gt' | 'lt' | 'crossAbove' | 'crossBelow'; right: Operand }
export type StrategySpec = { kind: 'macd'; fast: number; slow: number; signal: number }
  | { kind: 'macd-risk'; fast:number; slow:number; signal:number; takeProfitPct:number; stopLossPct:number }
  | { kind: 'rules'; entry: Rule; exit: Rule };
export const DEFAULT_STRATEGY: StrategySpec = { kind: 'macd', fast: 12, slow: 26, signal: 9 };

export interface PaperPosition { quantity: number; averagePrice: number }
export interface PaperFill {
  id: string;
  time: number;
  price: number;
  side: 'buy' | 'sell';
  quantity: number;
  fee: number;
  reason: string;
  positionAfter: number;
  /** Marked at the unslipped reference price, including this fill's costs. */
  equityAfter: number;
}
export interface PaperAccount {
  initialCapital: number;
  cash: number;
  position: PaperPosition;
  /** Gross closed-position profit less ALL fees paid, including open entry fees. */
  realizedPnl: number;
  feesPaid: number;
  closedTrades: number;
  winningTrades: number;
  /** Net profit accrued within the current round trip, for closed-trade win rate. */
  openTradePnl: number;
  nextFillId: number;
}
export interface PaperExecutionOptions {
  feeBps: number;
  slippageBps: number;
  allowShort: boolean;
  leverage?: number;
  reason?: string;
}
export interface PaperOrderResult { account: PaperAccount; fill?: PaperFill; error?: string }
export type OrderSizing = {mode:'allocation'|'quantity'|'amount';value:number};
export interface PaperTargetOptions extends PaperExecutionOptions { allocationPct: number; sizing?:OrderSizing }
export interface PaperTargetResult { account: PaperAccount; fills: PaperFill[]; errors?: string[] }
export interface BacktestOptions extends PaperExecutionOptions {
  strategy: StrategySpec;
  initialCapital: number;
  allocationPct: number;
  sizing?:OrderSizing;
  from: number;
  to: number;
  /** Desired positions supplied by an external causal strategy, one per source bar. */
  targets?: readonly TargetPosition[];
}
export interface BacktestResult {
  fills: PaperFill[];
  position: PaperPosition;
  cash: number;
  equity: number;
  netPnl: number;
  realizedPnl: number;
  unrealizedPnl: number;
  returnPct: number;
  maxDrawdownPct: number;
  winRate: number;
  closedTrades: number;
  feesPaid: number;
  equityCurve: { time: number; equity: number }[];
  rejectedOrders: { time: number; reason: string }[];
  account: PaperAccount;
}

const finite = (n: number) => Number.isFinite(n);
const positive = (n: number) => finite(n) && n > 0;
function validCosts(options: PaperExecutionOptions): boolean {
  return finite(options.feeBps) && options.feeBps >= 0 && options.feeBps < 10_000
    && finite(options.slippageBps) && options.slippageBps >= 0 && options.slippageBps < 10_000
    && typeof options.allowShort === 'boolean'
    && (options.leverage===undefined || (Number.isInteger(options.leverage) && options.leverage>=1&&options.leverage<=125));
}

function validateBars(bars: readonly Bar[]): void {
  let previous = -Infinity;
  for (const bar of bars) {
    if (!finite(bar.time) || bar.time <= previous) throw new Error('Bar times must be finite, unique and strictly increasing.');
    if (![bar.open, bar.high, bar.low, bar.close].every(positive)
      || bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) {
      throw new Error('OHLC prices must be positive finite numbers with valid high and low bounds.');
    }
    previous = bar.time;
  }
}

function validatePeriod(period: number): void {
  if (!Number.isSafeInteger(period) || period < 1) throw new Error('Indicator periods must be positive integers.');
}
function validateOperand(operand: Operand): void {
  if (!operand || typeof operand !== 'object') throw new Error('A rule operand is required.');
  if (operand.kind === 'constant') {
    if (!finite(operand.value)) throw new Error('Rule constants must be finite.');
  } else if (operand.kind === 'sma' || operand.kind === 'ema' || operand.kind === 'rsi') validatePeriod(operand.period);
  else if (operand.kind !== 'close') throw new Error('Unknown rule operand.');
}
function validateStrategy(spec: StrategySpec): void {
  if (!spec || typeof spec !== 'object') throw new Error('A strategy is required.');
  if (spec.kind === 'macd' || spec.kind === 'macd-risk') {
    [spec.fast, spec.slow, spec.signal].forEach(validatePeriod);
    if(spec.kind==='macd-risk'&&(!positive(spec.takeProfitPct)||!positive(spec.stopLossPct)||spec.stopLossPct>=100||spec.takeProfitPct>=100))throw Error(msg('익절·손절 비율은 0보다 크고100보다 작아야 합니다.','Take-profit and stop-loss percentages must be greater than 0 and less than 100.'));
  } else if (spec.kind === 'rules') {
    for (const rule of [spec.entry, spec.exit]) {
      if (!rule || !['gt', 'lt', 'crossAbove', 'crossBelow'].includes(rule.op)) throw new Error('Unknown rule operator.');
      validateOperand(rule.left); validateOperand(rule.right);
    }
  } else throw new Error('Unknown strategy type.');
}

function indicatorValues(closes: Float64Array, operand: Operand): Float64Array {
  if (operand.kind === 'close') return closes;
  if (operand.kind === 'constant') return new Float64Array(closes.length).fill(operand.value);
  if (operand.kind === 'ema') return pineEma(closes, operand.period);
  const values = new Float64Array(closes.length).fill(NaN);
  const period = operand.period;
  if (operand.kind === 'sma') {
    let sum = 0;
    for (let i = 0; i < closes.length; i++) {
      sum += closes[i]!;
      if (i >= period) sum -= closes[i - period]!;
      if (i >= period - 1) values[i] = sum / period;
    }
    return values;
  }
  let gain = 0, loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const change = closes[i]! - closes[i - 1]!;
    if (i <= period) {
      gain += Math.max(change, 0) / period;
      loss += Math.max(-change, 0) / period;
    } else {
      gain = (gain * (period - 1) + Math.max(change, 0)) / period;
      loss = (loss * (period - 1) + Math.max(-change, 0)) / period;
    }
    if (i >= period) values[i] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  }
  return values;
}

/** Causal desired positions; 0 means flat, never "unchanged". Rule exits take priority. */
export function evaluateStrategy(bars: readonly Bar[], spec: StrategySpec): TargetPosition[] {
  validateBars(bars); validateStrategy(spec);
  const closes = Float64Array.from(bars, bar => bar.close);
  const targets: TargetPosition[] = new Array(bars.length).fill(0);
  let position: TargetPosition = 0;
  if (spec.kind === 'macd' || spec.kind === 'macd-risk') {
    const fast = pineEma(closes, spec.fast), slow = pineEma(closes, spec.slow);
    const line = Float64Array.from(fast, (value, i) => value - slow[i]!);
    const signal = pineEma(line, spec.signal);
    for (let i = 1; i < bars.length; i++) {
      const previous = line[i - 1]! - signal[i - 1]!;
      const current = line[i]! - signal[i]!;
      if (current > 0 && previous <= 0) position = 1;
      else if (current < 0 && previous >= 0) position = -1;
      targets[i] = position;
    }
    return targets;
  }
  const cache = new Map<string, Float64Array>();
  const values = (operand: Operand): Float64Array => {
    const key = JSON.stringify(operand);
    let data = cache.get(key);
    if (!data) { data = indicatorValues(closes, operand); cache.set(key, data); }
    return data;
  };
  const matches = (rule: Rule, i: number): boolean => {
    const left = values(rule.left), right = values(rule.right);
    if (!finite(left[i]!) || !finite(right[i]!)) return false;
    if (rule.op === 'gt') return left[i]! > right[i]!;
    if (rule.op === 'lt') return left[i]! < right[i]!;
    if (!i || !finite(left[i - 1]!) || !finite(right[i - 1]!)) return false;
    return rule.op === 'crossAbove' ? left[i]! > right[i]! && left[i - 1]! <= right[i - 1]!
      : left[i]! < right[i]! && left[i - 1]! >= right[i - 1]!;
  };
  for (let i = 0; i < bars.length; i++) {
    if (matches(spec.exit, i)) position = 0;
    else if (matches(spec.entry, i)) position = 1;
    targets[i] = position;
  }
  return targets;
}

export function createPaperAccount(initialCapital: number): PaperAccount {
  if (!positive(initialCapital)) throw new Error('Initial capital must be finite and positive.');
  return { initialCapital, cash: initialCapital, position: { quantity: 0, averagePrice: 0 },
    realizedPnl: 0, feesPaid: 0, closedTrades: 0, winningTrades: 0, openTradePnl: 0, nextFillId: 1 };
}

/** Immutable market execution. New exposure is capped at 1× current equity; reducing risk is always allowed. */
export function executePaperOrder(account: PaperAccount, side: 'buy' | 'sell', quantity: number,
  referencePrice: number, time: number, options: PaperExecutionOptions): PaperOrderResult {
  const reject = (error: string): PaperOrderResult => ({ account, error });
  if ((side !== 'buy' && side !== 'sell') || !positive(quantity) || !positive(referencePrice) || !finite(time)) {
    return reject('Order quantity, price and time must be valid finite numbers.');
  }
  if (!validCosts(options)) return reject('Fees and slippage must be between 0 and 10,000 basis points.');
  const direction = side === 'buy' ? 1 : -1;
  const delta = direction * quantity;
  const price = referencePrice * (1 + direction * options.slippageBps / 10_000);
  const fee = quantity * price * options.feeBps / 10_000;
  const previous = account.position.quantity;
  const next = previous + delta;
  const closing = previous * delta < 0 ? Math.min(Math.abs(previous), quantity) : 0;
  const opening = Math.max(0, quantity - closing);
  const cashRaw = account.cash - delta * price - fee;
  if (![price, fee, next, cashRaw, next * referencePrice].every(finite)) return reject('Order arithmetic exceeds finite numeric limits.');
  const tolerance = Math.max(Math.abs(account.cash), quantity * price, Math.abs(next) * referencePrice) * Number.EPSILON * 16;
  const cash = Math.abs(cashRaw) <= tolerance ? 0 : cashRaw;
  const equity = cash + next * referencePrice;
  if (!finite(equity)) return reject('Order arithmetic exceeds finite numeric limits.');
  if (opening > 0) {
    if (next < 0 && !options.allowShort) return reject('Short selling is disabled.');
    if (options.leverage===undefined) {
      if (next > 0 && cash < -tolerance) return reject('Insufficient cash including fees and slippage.');
      if (Math.abs(next) * referencePrice > Math.max(0, equity) + tolerance) {
        return reject('New exposure would exceed one times account equity.');
      }
    } else if (Math.abs(next)*price/options.leverage>equity+tolerance) {
      return reject(msg('주문 증거금과 수수료를 충당할 예수금이 부족합니다.','Not enough cash to cover the order margin and fee.'));
    }
  }
  const grossProfit = closing * (price - account.position.averagePrice) * Math.sign(previous);
  const closingFee = fee * closing / quantity;
  const openingFee = fee - closingFee;
  let openTradePnl = account.openTradePnl + grossProfit - closingFee;
  let closedTrades = account.closedTrades;
  let winningTrades = account.winningTrades;
  if (closing > 0 && closing === Math.abs(previous)) {
    closedTrades++;
    if (openTradePnl > 0) winningTrades++;
    openTradePnl = 0;
  }
  openTradePnl -= openingFee;
  let averagePrice = account.position.averagePrice;
  if (!next) averagePrice = 0;
  else if (!previous || previous * next < 0) averagePrice = price;
  else if (opening > 0) averagePrice = (Math.abs(previous) * averagePrice + opening * price) / Math.abs(next);
  const updated: PaperAccount = { ...account, cash, position: { quantity: next, averagePrice },
    realizedPnl: account.realizedPnl + grossProfit - fee, feesPaid: account.feesPaid + fee,
    closedTrades, winningTrades, openTradePnl, nextFillId: account.nextFillId + 1 };
  return { account: updated, fill: { id: `paper-${account.nextFillId}`, time, price, side, quantity, fee,
    reason: options.reason ?? 'manual', positionAfter: next, equityAfter: equity } };
}

/** Apply a new desired position once; repeated same-side targets never rebalance. */
export function executePaperTarget(account: PaperAccount, target: TargetPosition, referencePrice: number,
  time: number, options: PaperTargetOptions): PaperTargetResult {
  if ((target !== -1 && target !== 0 && target !== 1) || !positive(referencePrice) || !finite(time)
    || !finite(options.allocationPct) || options.allocationPct < 0 || options.allocationPct > 100 || !validCosts(options)) {
    return { account, fills: [], errors: ['Target, price, time, allocation and execution costs must be valid.'] };
  }
  if(options.sizing&&(!['allocation','quantity','amount'].includes(options.sizing.mode)||!positive(options.sizing.value)||(options.sizing.mode==='allocation'&&options.sizing.value>100)))return {account,fills:[],errors:[msg('유효한 주문 수량·금액·비중을 입력해주세요.','Enter a valid order quantity, amount or allocation.')]};
  const desired = target < 0 && !options.allowShort ? 0 : target;
  const previous = Math.sign(account.position.quantity);
  if (previous === desired) return { account, fills: [] };
  const fills: PaperFill[] = [], errors: string[] = [];
  let current = account;
  const execute = (side: 'buy' | 'sell', quantity: number, reason: string): void => {
    const result = executePaperOrder(current, side, quantity, referencePrice, time, { ...options, reason });
    current = result.account;
    if (result.fill) fills.push(result.fill);
    if (result.error) errors.push(result.error);
  };
  if (previous) execute(previous > 0 ? 'sell' : 'buy', Math.abs(current.position.quantity), desired ? 'reversal-close' : 'exit');
  const allocation=options.sizing?.mode==='allocation'?options.sizing.value:options.allocationPct;
  if (desired && !current.position.quantity && (options.sizing&&options.sizing.mode!=='allocation'||allocation>0)) {
    const budget = Math.max(0, current.cash) * allocation / 100;
    const feeRate = options.feeBps / 10_000, slipRate = options.slippageBps / 10_000;
    const fillPrice = referencePrice * (1 + desired * slipRate);
    const perUnit = desired > 0 ? fillPrice * (1 + feeRate)
      : referencePrice + (referencePrice - fillPrice) + fillPrice * feeRate;
    const quantity = options.sizing?.mode==='quantity'?options.sizing.value:options.sizing?.mode==='amount'?options.sizing.value/fillPrice:budget / perUnit;
    if (quantity > 0) execute(desired > 0 ? 'buy' : 'sell', quantity, previous ? 'reversal-open' : 'entry');
  }
  return errors.length ? { account: current, fills, errors } : { account: current, fills };
}

/** Quote-currency amount is execution notional, excluding separately charged fees. */
export function executePaperSizedOrder(account:PaperAccount,side:'buy'|'sell',sizing:OrderSizing,price:number,time:number,options:PaperExecutionOptions):PaperOrderResult {
  if(!positive(sizing.value)||!['quantity','amount'].includes(sizing.mode))return {account,error:msg('유효한 수량 또는 금액을 입력해주세요.','Enter a valid quantity or amount.')};
  const executionPrice=price*(1+(side==='buy'?1:-1)*options.slippageBps/10000);
  return executePaperOrder(account,side,sizing.mode==='amount'?sizing.value/executionPrice:sizing.value,price,time,options);
}
export function riskExit(account:PaperAccount,bar:Bar,spec:StrategySpec,openOnly=false):{price:number;reason:string}|null {
  if(spec.kind!=='macd-risk'||!account.position.quantity)return null;
  const long=account.position.quantity>0,avg=account.position.averagePrice;
  const profit=avg*(1+(long?1:-1)*spec.takeProfitPct/100),loss=avg*(1-(long?1:-1)*spec.stopLossPct/100);
  if(long?bar.open<=loss:bar.open>=loss)return {price:bar.open,reason:'stop-loss'};
  if(long?bar.open>=profit:bar.open<=profit)return {price:bar.open,reason:'take-profit'};
  if(openOnly)return null;
  if(long?bar.low<=loss:bar.high>=loss)return {price:loss,reason:'stop-loss'};
  if(long?bar.high>=profit:bar.low<=profit)return {price:profit,reason:'take-profit'};
  return null;
}
/**
 * Signals at a source candle's close fill only at the following candle's open.
 * Both signal candle and fill timestamp must be inside [from, to]. Earlier bars
 * warm indicators; their position state never creates an order inside the range.
 * Positions are held until a new target, without rebalancing or end liquidation.
 */
export function runBacktest(bars: readonly Bar[], options: BacktestOptions): BacktestResult {
  validateBars(bars); validateStrategy(options.strategy);
  if (!positive(options.initialCapital) || !finite(options.allocationPct) || options.allocationPct < 0 || options.allocationPct > 100
    || !validCosts(options) || !finite(options.from) || !finite(options.to) || options.from > options.to) {
    throw new Error('Backtest capital, allocation, costs and inclusive interval must be valid finite values.');
  }
  if(options.sizing&&(!['allocation','quantity','amount'].includes(options.sizing.mode)||!positive(options.sizing.value)||(options.sizing.mode==='allocation'&&options.sizing.value>100)))throw Error(msg('유효한 주문 수량·금액·비중을 입력해주세요.','Enter a valid order quantity, amount or allocation.'));
  const supplied = options.targets;
  if (supplied && (supplied.length !== bars.length || Array.from(supplied).some(value => value !== -1 && value !== 0 && value !== 1))) {
    throw new Error('Strategy targets must contain exactly one -1, 0 or 1 per source bar.');
  }
  const targets = supplied ?? evaluateStrategy(bars, options.strategy);
  let account = createPaperAccount(options.initialCapital);
  const fills: PaperFill[] = [], rejectedOrders: { time: number; reason: string }[] = [];
  const equityCurve: { time: number; equity: number }[] = [];
  let mark = 0, peak = options.initialCapital, maxDrawdownPct = 0;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    if (bar.time < options.from) continue;
    if (bar.time > options.to) break;
    const exitRisk=(openOnly:boolean)=>{const exit=riskExit(account,bar,options.strategy,openOnly);if(exit){const result=executePaperOrder(account,account.position.quantity>0?'sell':'buy',Math.abs(account.position.quantity),exit.price,bar.time,{...options,reason:exit.reason});account=result.account;if(result.fill)fills.push(result.fill);if(result.error)rejectedOrders.push({time:bar.time,reason:result.error});}};
    exitRisk(true);
    if (i > 0 && bars[i - 1]!.time >= options.from && targets[i - 1] !== (i > 1 ? targets[i - 2] : 0)) {
      const result = executePaperTarget(account, targets[i - 1]!, bar.open, bar.time, options);
      account = result.account;
      fills.push(...result.fills);
      for (const reason of result.errors ?? []) rejectedOrders.push({ time: bar.time, reason });
    }
    exitRisk(false);
    mark = bar.close;
    const equity = account.cash + account.position.quantity * mark;
    equityCurve.push({ time: bar.time, equity });
    peak = Math.max(peak, equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, (peak - equity) / peak * 100);
  }
  const equity = account.cash + account.position.quantity * mark;
  const unrealizedPnl = account.position.quantity * (mark - account.position.averagePrice);
  return { account, fills, position: { ...account.position }, cash: account.cash, equity,
    netPnl: equity - options.initialCapital, realizedPnl: account.realizedPnl, unrealizedPnl,
    returnPct: (equity - options.initialCapital) / options.initialCapital * 100, maxDrawdownPct,
    winRate: account.closedTrades ? account.winningTrades / account.closedTrades * 100 : 0,
    closedTrades: account.closedTrades, feesPaid: account.feesPaid, equityCurve, rejectedOrders };
}
