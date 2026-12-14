"""
라오어 VR (정석 고정 그리드) 전략

매 사이클 첫 시작일(Day 1)에 설정한 매수/매도 그리드를 2주간 그대로 유지하는 방식입니다.
  - 특정 매수/매도 지정가 주문이 장중에 체결되면, 다음 사이클 전환 전까지 해당 주문은 보류(재주문 없음)됩니다.
  - 매일 보유량이나 현재가 변동에 따라 그리드를 매일 재조정하지 않는, 라오어 VR의 전통적인 오프라인/엑셀 백테스트 정석 방식입니다.
"""

from __future__ import annotations

import logging
import math
import pandas as pd
from data.fetcher import fetch
from utils.metrics import summarize, compute_running_metrics

logger = logging.getLogger(__name__)

STRATEGY_TITLE = "라오어 VR (정석 고정 그리드)"
STRATEGY_DESCRIPTION = (
    "매 사이클 시작일에 설정한 매수/매도 그리드 가격을 2주(10거래일) 동안 고정하여 유지하는 전통적인 정석 방식입니다. "
    "주문이 체결되면 해당 가격대의 주문은 다음 사이클이 올 때까지 보류(비활성화)됩니다."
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


# ── 핵심 계산 함수 (정적 버전 그대로 활용) ───────────────────

def _calc_new_v(v_old: float, pool: float, g: float, cycle_amount: float) -> float:
    return round(v_old + (pool / g) + cycle_amount, 4)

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


# ── 백테스트 실행 엔진 ───────────────────────────────────────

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

    # 첫 거래일: 초기 V 세팅 + 초기 매수
    first_open = float(df["Open"].iloc[0])
    v          = init_cap * 0.95
    init_qty   = max(1, int(v / first_open))
    qty        = init_qty
    pool      -= init_qty * first_open
    trades = [{"date":df.index[0].strftime("%Y-%m-%d"),"action":"BUY","qty":init_qty,"price":first_open,"tag":"initial"}]

    # 2주(10거래일)간 고정 유지할 매수/매도 그리드 변수
    cycle_buys = []
    cycle_sells = []
    daily_data = []

    for dt, row in df.iterrows():
        open_p  = float(row.get("Open",  row["Close"]))
        high_p  = float(row.get("High",  row["Close"]))
        low_p   = float(row.get("Low",   row["Close"]))
        close_p = float(row["Close"])

        # ── 사이클 갱신 및 V값 재설정 판단 ────────────────────────
        # 첫 거래일이거나 cycle_day가 설정한 일수에 도달했을 때 새 사이클 돌입
        is_start_of_cycle = (cycle_day == 0) or (cycle_day >= cyc_days)

        if is_start_of_cycle and cycle_day >= cyc_days:
            pool  += cyc_amt
            if cyc_amt > 0:
                total_invested += cyc_amt
            v         = _calc_new_v(v, pool, g, cyc_amt)
            cycle_day = 0

        # 사이클 첫 시작일에만 그리드를 계산하여 2주간 "고정" 적용
        if is_start_of_cycle or len(cycle_buys) == 0:
            min_band, max_band = _calc_bands(v, band_r)

            # 사이클 시작 시점의 qty, pool, open_p 기준으로 그리드 생성
            raw_sells = _sell_grid(max_band, qty, open_p) if qty > 1 else []
            raw_buys  = _buy_grid(min_band, qty, pool, pool_ratio, open_p) if pool > 0 else []

            # 체결 상태 추적(filled)이 가능한 리스트 형태로 저장
            cycle_sells = [{"price": s["price"], "qty": s["qty"], "filled": False} for s in raw_sells]
            cycle_buys  = [{"price": b["price"], "qty": b["qty"], "filled": False} for b in raw_buys]

        cycle_day += 1

        # ── 장중 체결 시뮬레이션 (아직 체결되지 않은 주문들만 투입) ──────────────────
        buy_qty, buy_cost = 0, 0.0
        for b in cycle_buys:
            if not b["filled"]:
                # 저가가 지정한 매수가 이하로 하락했을 때 체결
                if low_p <= b["price"]:
                    buy_qty  += b["qty"]
                    buy_cost += b["price"] * b["qty"]
                    trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"BUY","qty":b["qty"],"price":b["price"],"tag":"grid"})
                    b["filled"] = True

        sell_qty, sell_earn = 0, 0.0
        for s in cycle_sells:
            if not s["filled"]:
                # 고가가 지정한 매도가 이상으로 상승했을 때 체결
                if high_p >= s["price"]:
                    sell_qty  += s["qty"]
                    sell_earn += s["price"] * s["qty"]
                    trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"SELL","qty":s["qty"],"price":s["price"],"tag":"grid"})
                    s["filled"] = True

        # 체결 데이터 업데이트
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
