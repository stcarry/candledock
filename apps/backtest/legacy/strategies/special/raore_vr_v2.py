"""
라오어 VR (Value Rebalancing) 전략

V값 기반 분할 매수/매도 그리드 전략:
  - V값: 목표 포트폴리오 가치
  - 밴드: V × (1 ± band_ratio%)
  - 매수망: min_band ÷ (qty+1, qty+2, ...) 가격대 지정가 주문
  - 매도망: max_band ÷ (qty, qty-1, ...) 가격대 지정가 주문
  - CYCLE_DAYS마다 V값 재조정 + 적립/인출
"""

from __future__ import annotations

import logging
import math
import pandas as pd
from data.fetcher import fetch
from utils.metrics import summarize, compute_running_metrics

logger = logging.getLogger(__name__)

STRATEGY_TITLE = "라오어 VR v2 (실력공식)"
STRATEGY_DESCRIPTION = (
    "V값 기반 분할 매수/매도 그리드 전략. 목표 자산가치(V)를 기준으로 상하 밴드를 설정하고, "
    "가격이 밴드 내 지정가에 도달할 때마다 자동 매수/매도합니다. (실력공식 적용 완료)"
)

STRATEGY_PARAMS = [
    {
        "name": "initial_capital",
        "label": "초기 투자금 (예수금)",
        "type": "number",
        "default": 10000,
        "required": True,
        "hint": "초기 Pool 금액 (예수금)",
        "min": 1,
        "step": 1,
    },
    {
        "name": "vr_mode",
        "label": "운용 모드",
        "type": "select",
        "default": "accumulate",
        "required": True,
        "hint": "모드 선택 시 아래 G값·풀 비율·사이클 금액이 자동으로 채워집니다 (직접 수정 가능)",
        "options": [
            {"value": "accumulate", "label": "적립식 — 매 사이클 추가 납입"},
            {"value": "lump_sum",   "label": "거치식 — 추가 납입 없음"},
            {"value": "withdraw",   "label": "인출식 — 매 사이클 인출"},
        ],
        # 모드별 연동 기본값 (프론트 자동 채움용)
        "mode_defaults": {
            "accumulate": {"g": 10, "pool_usage_ratio": 75, "cycle_amount": 200},
            "lump_sum":   {"g": 10, "pool_usage_ratio": 50, "cycle_amount": 0},
            "withdraw":   {"g": 20, "pool_usage_ratio": 25, "cycle_amount": -100},
        },
    },
    {
        "name": "g",
        "label": "G값 (분할 계수)",
        "type": "number",
        "default": 10,
        "required": False,
        "hint": "V를 G등분하여 Pool 재조정 속도 결정",
        "min": 1,
        "max": 100,
        "step": 1,
    },
    {
        "name": "pool_usage_ratio",
        "label": "풀 사용 비율 (%)",
        "type": "number",
        "default": 75,
        "required": False,
        "hint": "사이클당 매수에 쓸 Pool의 최대 비율",
        "min": 1,
        "max": 100,
        "step": 1,
    },
    {
        "name": "cycle_amount",
        "label": "사이클당 적립/인출 금액",
        "type": "number",
        "default": 200,
        "required": False,
        "hint": "사이클마다 Pool에 추가할 금액 (인출식은 자동으로 음수 처리됨)",
        "step": 1,
    },
    {
        "name": "band_ratio",
        "label": "밴드 비율 (%)",
        "type": "number",
        "default": 15,
        "required": False,
        "hint": "V 기준 ±N% 범위에서 매수/매도망 생성 (기본: 15%)",
        "min": 1,
        "max": 50,
        "step": 0.5,
    },
    {
        "name": "cycle_days",
        "label": "사이클 기간 (거래일)",
        "type": "number",
        "default": 10,
        "required": False,
        "hint": "1 사이클 = N 거래일 (기본: 10거래일)",
        "min": 1,
        "max": 100,
        "step": 1,
    },
]


# ── 핵심 로직 ───────────────────────────────────────────

def _calc_new_v(v_old: float, pool_old: float, g: float, cycle_amount: float, e_eval: float) -> float:
    # 실력공식 항 추가: (현재 평가금 E - 이전 목표금 V) / (2 * 루트G)
    skill_term = (e_eval - v_old) / (2 * math.sqrt(g))
    return round(v_old + (pool_old / g) + skill_term + cycle_amount, 4)

def _calc_bands(v: float, band_ratio_pct: float):
    r = band_ratio_pct / 100.0
    return round(v * (1 - r), 4), round(v * (1 + r), 4)

def _sell_grid(max_band: float, qty: int, open_p: float) -> list:
    grid = []
    remaining = qty
    while remaining > 1:
        price = round(max_band / remaining, 4)
        if price > open_p:
            grid.append({"price": price, "qty": 1})
        remaining -= 1
    return grid

def _buy_grid(min_band: float, qty: int, pool: float, pool_ratio: float, open_p: float) -> list:
    grid    = []
    limit   = pool * pool_ratio
    spent   = 0.0
    sim_qty = qty
    while True:
        sim_qty += 1
        price = round(min_band / sim_qty, 4)
        if spent + price > limit or price < 0.01:
            break
        if price < open_p:
            grid.append({"price": price, "qty": 1})
            spent += price
    return grid


def run(params: dict) -> dict:
    ticker     = params["ticker"].strip().upper()
    start      = params["start_date"]
    end        = params["end_date"]
    init_cap   = float(params.get("initial_capital", 10000))
    vr_mode    = params.get("vr_mode", "accumulate")
    g          = float(params.get("g", 10))
    pool_ratio = float(params.get("pool_usage_ratio", 75)) / 100.0
    cyc_amt    = float(params.get("cycle_amount", 200))
    band_r     = float(params.get("band_ratio", 15))
    cyc_days   = int(float(params.get("cycle_days", 10)))

    # 모드별 cycle_amount 처리
    if vr_mode == "lump_sum":
        cyc_amt = 0.0
    elif vr_mode == "withdraw":
        cyc_amt = -abs(cyc_amt)

    df = fetch(ticker, start, end, "open")
    if df.empty:
        raise ValueError(f"데이터 없음: {ticker}")

    # ── 기간 자동 조정 로직 ──────────────────────
    requested_start = pd.Timestamp(start)
    actual_start    = df.index.min()

    notices = []
    if actual_start > requested_start:
        notice_msg = f"종목({ticker})이 요청하신 시작일({start})에 존재하지 않아, " \
                     f"백테스트 시작일을 {actual_start.strftime('%Y-%m-%d')}로 자동 조정했습니다."
        notices.append(notice_msg)
        # 이미 fetch에서 그 이후 데이터만 가져오므로 별도 슬라이싱은 불필요할 수 있으나 명시적 처리
        df = df[df.index >= actual_start]

    currency = df.attrs.get("currency", "USD")
    name     = df.attrs.get("name", ticker)

    # ── 상태 초기화 ──────────────────────────────────────
    pool           = init_cap
    qty            = 0
    v              = 0.0
    cycle_day      = 0
    total_invested = init_cap
    equity_list    = []
    daily_data     = []

    # 첫 거래일: 초기 V 세팅 + 초기 매수
    first_open = float(df["Open"].iloc[0])
    v          = init_cap * 0.95
    init_qty   = max(1, int(v / first_open))
    qty        = init_qty
    pool      -= init_qty * first_open
    trades = [{"date":df.index[0].strftime("%Y-%m-%d"),"action":"BUY","qty":init_qty,"price":first_open,"tag":"initial"}]

    for dt, row in df.iterrows():
        open_p  = float(row.get("Open",  row["Close"]))
        high_p  = float(row.get("High",  row["Close"]))
        low_p   = float(row.get("Low",   row["Close"]))
        close_p = float(row["Close"])

        # ── 사이클 갱신 ──────────────────────────────────
        if cycle_day >= cyc_days:
            # 1. 기존 Pool 기준으로 실력공식 V값 재계산 (입금 전)
            e_eval = qty * open_p
            v = _calc_new_v(v, pool, g, cyc_amt, e_eval)

            # 2. 적립금 반영 (Pool 갱신)
            pool  += cyc_amt
            if cyc_amt > 0:
                total_invested += cyc_amt

            cycle_day = 0
        cycle_day += 1

        # ── 밴드 + 그리드 생성 ────────────────────────────
        min_band, max_band = _calc_bands(v, band_r)
        sells = _sell_grid(max_band, qty, open_p) if qty > 1 else []
        buys  = _buy_grid(min_band, qty, pool, pool_ratio, open_p) if pool > 0 else []

        # ── 장중 체결 시뮬레이션 ──────────────────────────
        buy_qty, buy_cost = 0, 0.0
        for b in buys:
            if low_p <= b["price"]:
                buy_qty  += b["qty"]
                buy_cost += b["price"] * b["qty"]
                trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"BUY","qty":b["qty"],"price":b["price"],"tag":"grid"})

        sell_qty, sell_earn = 0, 0.0
        for s in sells:
            if high_p >= s["price"]:
                sell_qty  += s["qty"]
                sell_earn += s["price"] * s["qty"]
                trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"SELL","qty":s["qty"],"price":s["price"],"tag":"grid"})

        qty  = qty + buy_qty - sell_qty
        pool = pool - buy_cost + sell_earn

        stock_eval   = qty * close_p
        total_equity = stock_eval + pool

        equity_list.append((dt, total_equity))

        daily_data.append({
            "date":         dt.strftime("%Y-%m-%d"),
            "close":        round(close_p, 4),
            "v":            round(v, 2),
            "min_band":     round(min_band, 2),
            "max_band":     round(max_band, 2),
            "qty":          int(qty),
            "stock_eval":   round(stock_eval, 2),
            "pool":         round(pool, 2),
            "total_equity": round(total_equity, 2),
            "buy_qty":      int(buy_qty),
            "sell_qty":     int(sell_qty),
            "invested":     round(total_invested, 2),
        })

    daily_data = compute_running_metrics(daily_data, df.index[0])

    equity_series = pd.Series(
        [val for _, val in equity_list],
        index=pd.DatetimeIndex([d for d, _ in equity_list]),
        name=ticker,
    )

    metrics = summarize(equity_series, total_invested, currency)
    metrics["name"] = name

    return {
        "results": [{
            "ticker":        ticker,
            "name":          name,
            "equity_series": equity_series,
            "metrics":       metrics,
            "daily_data":    daily_data,
            "trades": trades,
            "currency":      currency,
        }],
        "benchmark": None,
        "notices":   notices,
    }
