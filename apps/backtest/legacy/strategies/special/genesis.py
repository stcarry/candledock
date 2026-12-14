"""
Genesis 전략 (LOC 장마감지정가 매매 백테스트 엔진)

전날 종가(prev close)만으로 다음날 LOC(Limit-On-Close, 장마감지정가) 주문가를 정해
사이클 단위 분할 매매를 수행하는 전략입니다.

LOC 체결 원리:
  - 매수 LOC(지정가 L): 당일 종가 Close <= L 이면 Close에 매수 체결
  - 매도 LOC(지정가 L): 당일 종가 Close >= L 이면 Close에 매도 체결
  - 체결가가 당일 종가이므로 일봉 종가 데이터만으로 정확히 시뮬레이션됩니다.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field
import pandas as pd
from data.fetcher import fetch
from utils.metrics import summarize, compute_running_metrics
from i18n import tr
from .._meta import lazy_strategy_attrs, no_data_error, start_adjusted_notice

logger = logging.getLogger(__name__)

def strategy_title() -> str:
    return tr("Genesis 전략", "Genesis Strategy")


def strategy_description() -> str:
    return tr(
        "전날 종가 기준 LOC(장마감지정가) 매매 전략. 일봉 종가만을 기반으로 주문가를 산출하여 "
        "장중 노이즈 없이 사이클 단위 분할 매매 및 익절을 수행합니다.",
        "A trading strategy based on LOC (Limit-On-Close) orders priced off the previous close. "
        "Order prices come from daily closing prices only, so it runs cycle-based scaled buying and "
        "take-profit selling without intraday noise.",
    )


def strategy_params() -> list:
    return [
        {
            "name": "initial_capital",
            "label": tr("초기 투자금 (예수금/Pool)", "Initial capital (cash / pool)"),
            "type": "number",
            "default": 10000,
            "required": True,
            "hint": tr(
                "초기 투자 Pool 금액 (원하는 금액을 자유롭게 입력하세요. 예: 10000, 7000)",
                "Initial investment pool (enter any amount you like, e.g. 10000, 7000)",
            ),
            "min": 1,
            "step": 1,
        },
        {
            "name": "preset",
            "label": tr("매매 규칙 프리셋", "Trading rule preset"),
            "type": "select",
            "default": "P_coef",
            "required": True,
            "hint": tr(
                "프리셋 선택 시 세부 계수가 자동으로 채워집니다 (직접 수정 가능)",
                "Selecting a preset auto-fills the detailed coefficients (you can still edit them)",
            ),
            "options": [
                {"value": "P_coef", "label": tr("P매매법 계수 이식 (큰 랠리 제외 종가 매집)", "P-method coefficients (accumulate at the close, excluding big rallies)")},
                {"value": "dip",    "label": tr("역발상 눌림목 (하락일에만 종가 매수)", "Contrarian pullback (buy at the close only on down days)")},
            ],
            "mode_defaults": {
                "P_coef": {
                    "new_buy1_k": 1.0697,
                    "new_buy2_k": 0.999,
                    "hold_buy1_k": 0.995,
                    "hold_buy2_k": 0.999,
                    "sell_all_k": 1.005,
                    "sell_ladder1_k": 1.0016,
                    "sell_ladder2_k": 1.010,
                    "slot_divisor": 14,
                    "q_all": 7,
                },
                "dip": {
                    "new_buy1_k": 0.99,
                    "new_buy2_k": 0.98,
                    "hold_buy1_k": 0.99,
                    "hold_buy2_k": 0.98,
                    "sell_all_k": 1.01,
                    "sell_ladder1_k": 1.01,
                    "sell_ladder2_k": 1.02,
                    "slot_divisor": 14,
                    "q_all": 7,
                },
            },
        },
        {
            "name": "cycle_reset",
            "label": tr("사이클 종료 후 운용 방식", "Handling after a cycle ends"),
            "type": "select",
            "default": "compound",
            "required": True,
            "hint": tr("전량 매도(사이클 종료) 시 잔금 처리 방식", "How the remaining cash is handled when everything is sold (cycle end)"),
            "options": [
                {"value": "compound", "label": tr("복리 이월 (잔금 전액을 다음 사이클 풀로 사용)", "Compound (carry the full balance into the next cycle's pool)")},
                {"value": "reset",    "label": tr("초기화 (매 사이클 초기 투자금으로 리셋)", "Reset (restart every cycle from the initial capital)")},
            ],
        },
        {
            "name": "slot_divisor",
            "label": tr("슬롯 분할 수 (slot_divisor)", "Slot divisor (slot_divisor)"),
            "type": "number",
            "default": 14,
            "required": False,
            "hint": tr("풀(S)을 나눌 슬롯 수 (기본: 14분할)", "Number of slots the pool (S) is divided into (default: 14)"),
            "min": 1,
            "max": 100,
            "step": 1,
        },
        {
            "name": "q_all",
            "label": tr("전량매도 수량 기준 (q_all)", "Full-sell quantity threshold (q_all)"),
            "type": "number",
            "default": 7,
            "required": False,
            "hint": tr(
                "보유 수량이 이 값 이하일 때 전량 매도 주문 (기본: 7주)",
                "Place a sell-all order when the held quantity is at or below this value (default: 7 shares)",
            ),
            "min": 1,
            "max": 100,
            "step": 1,
        },
        {
            "name": "new_buy1_k",
            "label": tr("새 사이클 매수1 계수 (new_buy1_k)", "New cycle buy 1 coefficient (new_buy1_k)"),
            "type": "number",
            "default": 1.0697,
            "required": False,
            "hint": tr("새 사이클 시작 시 전날종가 × k (기본: 1.0697)", "Previous close × k when a new cycle starts (default: 1.0697)"),
            "step": 0.0001,
        },
        {
            "name": "new_buy2_k",
            "label": tr("새 사이클 매수2 계수 (new_buy2_k)", "New cycle buy 2 coefficient (new_buy2_k)"),
            "type": "number",
            "default": 0.999,
            "required": False,
            "hint": tr("새 사이클 시작 시 전날종가 × k (기본: 0.999)", "Previous close × k when a new cycle starts (default: 0.999)"),
            "step": 0.0001,
        },
        {
            "name": "hold_buy1_k",
            "label": tr("보유중 매수1 계수 (hold_buy1_k)", "Holding buy 1 coefficient (hold_buy1_k)"),
            "type": "number",
            "default": 0.995,
            "required": False,
            "hint": tr("보유 중 min(전날종가, 평단) × k (기본: 0.995)", "While holding: min(previous close, average price) × k (default: 0.995)"),
            "step": 0.0001,
        },
        {
            "name": "hold_buy2_k",
            "label": tr("보유중 매수2 계수 (hold_buy2_k)", "Holding buy 2 coefficient (hold_buy2_k)"),
            "type": "number",
            "default": 0.999,
            "required": False,
            "hint": tr("보유 중 min(전날종가, 평단) × k (기본: 0.999)", "While holding: min(previous close, average price) × k (default: 0.999)"),
            "step": 0.0001,
        },
        {
            "name": "sell_all_k",
            "label": tr("전량 매도 계수 (sell_all_k)", "Sell-all coefficient (sell_all_k)"),
            "type": "number",
            "default": 1.005,
            "required": False,
            "hint": tr("Q <= q_all 일 때 평단 × k (기본: 1.005)", "Average price × k when Q <= q_all (default: 1.005)"),
            "step": 0.0001,
        },
        {
            "name": "sell_ladder1_k",
            "label": tr("부분매도 1선 계수 (sell_ladder1_k)", "Partial sell tier 1 coefficient (sell_ladder1_k)"),
            "type": "number",
            "default": 1.0016,
            "required": False,
            "hint": tr("Q > q_all 일 때 평단 × k (기본: 1.0016)", "Average price × k when Q > q_all (default: 1.0016)"),
            "step": 0.0001,
        },
        {
            "name": "sell_ladder2_k",
            "label": tr("부분매도 2선 계수 (sell_ladder2_k)", "Partial sell tier 2 coefficient (sell_ladder2_k)"),
            "type": "number",
            "default": 1.010,
            "required": False,
            "hint": tr("Q > q_all 일 때 평단 × k (기본: 1.010)", "Average price × k when Q > q_all (default: 1.010)"),
            "step": 0.0001,
        },
    ]


# STRATEGY_TITLE / STRATEGY_DESCRIPTION / STRATEGY_PARAMS 는 호출 시점의 언어로 계산된다 (strategies/_meta.py 참고).
__getattr__ = lazy_strategy_attrs(globals())


# ── 데이터 구조 ───────────────────────────────────────────

@dataclass
class Lot:
    qty: int
    price: float  # 매수 체결가(=당일 종가)


@dataclass
class Order:
    side: str      # 'BUY' | 'SELL'
    limit: float   # LOC 지정가
    qty: int
    tag: str       # 'new_buy1', 'hold_buy1', 'sell_all', 'sell_ladder1', 'sell_ladder2'


@dataclass
class State:
    cash: float
    S: float                       # 현 사이클 시작 풀(슬롯 계산 기준)
    qty: int = 0                   # 보유수량 Q
    avg: float = 0.0               # 평단 A
    lots: list[Lot] = field(default_factory=list)
    cycle_no: int = 1
    cycle_realized: float = 0.0    # 현 사이클 실현손익
    days_in_cycle: int = 0
    max_exposure: float = 0.0      # 사이클 중 최대 (avg*qty)/S


@dataclass
class Trade:
    date: str
    action: str    # 'BUY' | 'SELL'
    qty: int
    price: float
    tag: str
    cash_after: float
    qty_after: int
    avg_after: float


@dataclass
class CycleRecord:
    cycle_no: int
    start_date: str
    end_date: str
    days: int
    S_start: float
    cash_end: float
    realized: float
    ret_pct: float
    max_exposure: float


# ── 보조 함수 ─────────────────────────────────────────────

def slot_qty(S: float, ref_price: float, divisor: int) -> int:
    """floor((S / divisor) / 주문가). 1개 슬롯 예산으로 매수 가능한 주식 수."""
    if ref_price <= 0 or divisor <= 0:
        return 0
    return int(math.floor((S / divisor) / ref_price))


def generate_orders(st: State, prev_close: float, p: dict) -> list[Order]:
    orders: list[Order] = []
    div = int(p["slot_divisor"])

    if st.qty == 0:
        # ── 새 사이클: 매수만 (무매도) ──
        b1 = round(prev_close * p["new_buy1_k"], 2)
        b2 = round(prev_close * p["new_buy2_k"], 2)
        q1 = slot_qty(st.S, b1, div)
        q2 = slot_qty(st.S, b2, div)
        if q1 > 0:
            orders.append(Order("BUY", b1, q1, "new_buy1"))
        if q2 > 0:
            orders.append(Order("BUY", b2, q2, "new_buy2"))
        return orders

    # ── 보유 중 ──
    # 추가매수: 앵커 = min(전날종가, 평단)
    anchor = min(prev_close, st.avg)
    b1 = round(anchor * p["hold_buy1_k"], 2)
    b2 = round(anchor * p["hold_buy2_k"], 2)
    q1 = slot_qty(st.S, b1, div)
    q2 = slot_qty(st.S, b2, div)
    if q1 > 0:
        orders.append(Order("BUY", b1, q1, "hold_buy1"))
    if q2 > 0:
        orders.append(Order("BUY", b2, q2, "hold_buy2"))

    # 매도: 평단 앵커
    if st.qty <= p["q_all"]:
        # 소량 → 전량매도 한 줄
        s_all = round(st.avg * p["sell_all_k"], 2)
        orders.append(Order("SELL", s_all, st.qty, "sell_all"))
    else:
        # 다량 → 최근 lot 단위로 되파는 부분매도 래더 (lot 보존)
        if st.lots:
            lot_a = st.lots[-1]
            s1 = round(st.avg * p["sell_ladder1_k"], 2)
            orders.append(Order("SELL", s1, lot_a.qty, "sell_ladder1"))
        if len(st.lots) >= 2:
            lot_b = st.lots[-2]
            s2 = round(st.avg * p["sell_ladder2_k"], 2)
            orders.append(Order("SELL", s2, lot_b.qty, "sell_ladder2"))
    return orders


def _reduce_lots_lifo(st: State, qty: int) -> None:
    remaining = qty
    while remaining > 0 and st.lots:
        lot = st.lots[-1]
        if lot.qty <= remaining:
            remaining -= lot.qty
            st.lots.pop()
        else:
            lot.qty -= remaining
            remaining = 0


def execute_day(
    st: State,
    date: str,
    close: float,
    orders: list[Order],
    trades: list[Trade],
) -> tuple[int, int, list[str]]:
    st.days_in_cycle += 1
    actions = []
    total_buy_qty = 0
    total_sell_qty = 0

    # 1) 매도 LOC: 당일 종가 >= 지정가 이면 종가에 체결
    for od in orders:
        if od.side != "SELL":
            continue
        if st.qty <= 0:
            break
        if close >= od.limit:
            fill = min(od.qty, st.qty)
            if fill <= 0:
                continue
            proceeds = fill * close
            realized = fill * (close - st.avg)  # 평단 유지(H16)
            st.cash += proceeds
            st.cycle_realized += realized
            st.qty -= fill
            total_sell_qty += fill

            # LIFO lot 차감
            _reduce_lots_lifo(st, fill)
            if st.qty == 0:
                st.avg = 0.0
                st.lots.clear()

            tag_label = tr("전량매도", "Sell all") if od.tag == "sell_all" else tr("부분매도", "Partial sell")
            actions.append(tr(f"{tag_label} {fill}주(@{close:.2f})", f"{tag_label} {fill} sh (@{close:.2f})"))
            trades.append(Trade(date, "SELL", fill, close, od.tag, st.cash, st.qty, st.avg))

    # 2) 매수 LOC: 당일 종가 <= 지정가 이면 종가에 체결 (잔금 한도 내 부분체결 허용)
    for od in orders:
        if od.side != "BUY":
            continue
        if close <= od.limit:
            affordable = int(math.floor(st.cash / close)) if close > 0 else 0
            fill = min(od.qty, affordable)
            if fill <= 0:
                continue
            cost = fill * close
            new_qty = st.qty + fill
            st.avg = (st.qty * st.avg + cost) / new_qty
            st.qty = new_qty
            st.cash -= cost
            st.lots.append(Lot(fill, close))
            total_buy_qty += fill

            buy_tag = tr("신규매수", "New buy") if "new" in od.tag else tr("추가매수", "Add buy")
            actions.append(tr(f"{buy_tag} {fill}주(@{close:.2f})", f"{buy_tag} {fill} sh (@{close:.2f})"))
            trades.append(Trade(date, "BUY", fill, close, od.tag, st.cash, st.qty, st.avg))

    # 3) 노출 추적
    if st.S > 0 and st.qty > 0:
        exp = (st.avg * st.qty) / st.S
        st.max_exposure = max(st.max_exposure, exp)

    return total_buy_qty, total_sell_qty, actions


# ── 메인 실행 함수 ────────────────────────────────────────

def run(params: dict) -> dict:
    ticker = params["ticker"].strip().upper()
    start = params["start_date"]
    end = params["end_date"]
    init_cap = float(params.get("initial_capital", 10000))
    preset = params.get("preset", "P_coef")
    cycle_reset = (params.get("cycle_reset") == "reset")

    # 파라미터 계수 파싱 (프리셋 기본값 기준 fallback)
    preset_defaults = {
        "P_coef": {
            "new_buy1_k": 1.0697, "new_buy2_k": 0.999,
            "hold_buy1_k": 0.995, "hold_buy2_k": 0.999,
            "sell_all_k": 1.005, "sell_ladder1_k": 1.0016, "sell_ladder2_k": 1.010,
            "slot_divisor": 14, "q_all": 7,
        },
        "dip": {
            "new_buy1_k": 0.99, "new_buy2_k": 0.98,
            "hold_buy1_k": 0.99, "hold_buy2_k": 0.98,
            "sell_all_k": 1.01, "sell_ladder1_k": 1.01, "sell_ladder2_k": 1.02,
            "slot_divisor": 14, "q_all": 7,
        },
    }
    defaults = preset_defaults.get(preset, preset_defaults["P_coef"])

    p = {
        "new_buy1_k": float(params.get("new_buy1_k", defaults["new_buy1_k"])),
        "new_buy2_k": float(params.get("new_buy2_k", defaults["new_buy2_k"])),
        "hold_buy1_k": float(params.get("hold_buy1_k", defaults["hold_buy1_k"])),
        "hold_buy2_k": float(params.get("hold_buy2_k", defaults["hold_buy2_k"])),
        "sell_all_k": float(params.get("sell_all_k", defaults["sell_all_k"])),
        "sell_ladder1_k": float(params.get("sell_ladder1_k", defaults["sell_ladder1_k"])),
        "sell_ladder2_k": float(params.get("sell_ladder2_k", defaults["sell_ladder2_k"])),
        "slot_divisor": int(float(params.get("slot_divisor", defaults["slot_divisor"]))),
        "q_all": int(float(params.get("q_all", defaults["q_all"]))),
    }

    df = fetch(ticker, start, end, "close")
    if df.empty:
        raise ValueError(no_data_error(ticker))

    # ── 기간 자동 조정 로직 ──────────────────────
    requested_start = pd.Timestamp(start)
    actual_start = df.index.min()

    notices = []
    if actual_start > requested_start:
        notice_msg = start_adjusted_notice(ticker, start, actual_start.strftime('%Y-%m-%d'))
        notices.append(notice_msg)
        df = df[df.index >= actual_start]

    if len(df) < 2:
        raise ValueError(tr("백테스트에 필요한 데이터가 부족합니다 (최소 2거래일 필요).", "Not enough data for the backtest (at least 2 trading days required)."))

    currency = df.attrs.get("currency", "USD")
    name = df.attrs.get("name", ticker)

    # ── 상태 초기화 ──────────────────────────────
    st = State(cash=init_cap, S=init_cap)
    trades: list[Trade] = []
    cycles: list[CycleRecord] = []
    equity_list: list[tuple[pd.Timestamp, float]] = []
    daily_data: list[dict] = []

    cycle_start_date = df.index[0].strftime("%Y-%m-%d")
    cycle_start_S = st.S

    # 첫째 날: 시드 종가 기록 (주문 없음)
    first_dt = df.index[0]
    first_close = float(df["Close"].iloc[0])
    equity_list.append((first_dt, st.cash))
    daily_data.append({
        "date": first_dt.strftime("%Y-%m-%d"),
        "close": round(first_close, 4),
        "qty": 0,
        "avg_price": 0.0,
        "stock_eval": 0.0,
        "cash": round(st.cash, 2),
        "total_equity": round(st.cash, 2),
        "cycle_no": 1,
        "action": tr("시드 세팅 (관망)", "Seed set (hold)"),
        "invested": round(init_cap, 2),
        "buy_qty": 0,
        "sell_qty": 0,
    })

    # 둘째 날부터 시뮬레이션
    for i in range(1, len(df)):
        dt = df.index[i]
        date_str = dt.strftime("%Y-%m-%d")
        close_p = float(df["Close"].iloc[i])
        prev_close = float(df["Close"].iloc[i - 1])

        orders = generate_orders(st, prev_close, p)
        prev_qty = st.qty
        buy_qty, sell_qty, action_list = execute_day(st, date_str, close_p, orders, trades)

        # 사이클 종료 판정: 이전 보유가 있었는데 당일 전량 청산(Q=0)
        cycle_ended = False
        if prev_qty > 0 and st.qty == 0:
            cycle_ended = True
            ret_pct = (st.cash - cycle_start_S) / cycle_start_S * 100.0 if cycle_start_S > 0 else 0.0
            cycles.append(CycleRecord(
                cycle_no=st.cycle_no,
                start_date=cycle_start_date,
                end_date=date_str,
                days=st.days_in_cycle,
                S_start=cycle_start_S,
                cash_end=st.cash,
                realized=st.cycle_realized,
                ret_pct=ret_pct,
                max_exposure=st.max_exposure,
            ))

            # 새 사이클 준비
            st.cycle_no += 1
            st.cycle_realized = 0.0
            st.days_in_cycle = 0
            st.max_exposure = 0.0
            if cycle_reset:
                st.cash = init_cap
            st.S = st.cash
            cycle_start_S = st.S
            cycle_start_date = date_str

        stock_eval = st.qty * close_p
        total_equity = st.cash + stock_eval
        equity_list.append((dt, total_equity))

        action_text = ", ".join(action_list) if action_list else tr("관망", "Hold")
        if cycle_ended:
            action_text += tr(" (사이클 종료/익절)", " (cycle ended / take profit)")

        daily_data.append({
            "date": date_str,
            "close": round(close_p, 4),
            "qty": int(st.qty),
            "avg_price": round(st.avg, 4),
            "stock_eval": round(stock_eval, 2),
            "cash": round(st.cash, 2),
            "total_equity": round(total_equity, 2),
            "cycle_no": int(st.cycle_no if not cycle_ended else st.cycle_no - 1),
            "action": action_text,
            "invested": round(init_cap, 2),
            "buy_qty": int(buy_qty),
            "sell_qty": int(sell_qty),
        })

    # 지표 및 시계열 계산
    daily_data = compute_running_metrics(daily_data, df.index[0])

    equity_series = pd.Series(
        [v for _, v in equity_list],
        index=pd.DatetimeIndex([d for d, _ in equity_list]),
        name=ticker,
    )

    metrics = summarize(equity_series, init_cap, currency)
    metrics["name"] = name

    # 사이클 통계 요약 안내 메시지 생성
    closed_cnt = len(cycles)
    wins = [c for c in cycles if c.realized > 0]
    win_rate = (len(wins) / closed_cnt * 100.0) if closed_cnt > 0 else 0.0
    avg_cycle_ret = (sum(c.ret_pct for c in cycles) / closed_cnt) if closed_cnt > 0 else 0.0
    avg_cycle_days = (sum(c.days for c in cycles) / closed_cnt) if closed_cnt > 0 else 0.0

    notices.append(tr(
        f"[Genesis 전략 통계] 완결 사이클: {closed_cnt}회 | 사이클 승률: {win_rate:.1f}% | "
        f"사이클당 평균 수익률: {avg_cycle_ret:+.2f}% | 평균 사이클 기간: {avg_cycle_days:.1f}일 | "
        f"총 거래 횟수: {len(trades)}건",
        f"[Genesis strategy stats] Completed cycles: {closed_cnt} | Cycle win rate: {win_rate:.1f}% | "
        f"Avg return per cycle: {avg_cycle_ret:+.2f}% | Avg cycle length: {avg_cycle_days:.1f} days | "
        f"Total trades: {len(trades)}",
    ))

    # trades dict 변환
    formatted_trades = [
        {
            "date": t.date,
            "action": t.action,
            "qty": t.qty,
            "price": round(t.price, 4),
            "tag": t.tag,
            "cash_after": round(t.cash_after, 2),
            "qty_after": t.qty_after,
            "avg_after": round(t.avg_after, 4),
        }
        for t in trades
    ]

    return {
        "results": [{
            "ticker": ticker,
            "name": name,
            "equity_series": equity_series,
            "metrics": metrics,
            "daily_data": daily_data,
            "trades": formatted_trades,
            "currency": currency,
        }],
        "benchmark": None,
        "notices": notices,
    }
