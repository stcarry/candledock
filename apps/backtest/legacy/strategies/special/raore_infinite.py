"""
무한매수법 (Infinite Buy Strategy) v2.0

라오어의 무한매수법:
  - 초기 투자금을 N회(기본 40회)로 분할, 매일 1회분씩 종가 기준 매수
  - 평균 매수가 대비 목표 수익률(기본 10%) 달성 시 전량 익절
  - 익절 후 회차 초기화, 다시 1회분부터 매수 반복
"""

from __future__ import annotations

import logging
import pandas as pd
from data.fetcher import fetch
from utils.metrics import summarize, compute_running_metrics

logger = logging.getLogger(__name__)

STRATEGY_TITLE = "라오어 무한매수"
STRATEGY_DESCRIPTION = (
    "초기 투자금을 N회 분할 매수하고, 평균 매수가 대비 목표 수익률 도달 시 "
    "전량 익절 후 처음부터 반복하는 전략입니다. (단, 40회차 등 원금이 모두 소진되면 수익/손실에 상관없이 당일 종가로 전량 강제 청산 후 사이클이 리셋됩니다)"
)

STRATEGY_PARAMS = [
    {
        "name": "initial_capital",
        "label": "초기 투자금",
        "type": "number",
        "default": 10000,
        "required": True,
        "hint": "총 투자 예수금 (분할 매수 재원)",
        "min": 1,
        "step": 1,
    },
    {
        "name": "divide_count",
        "label": "분할 매수 횟수",
        "type": "number",
        "default": 40,
        "required": False,
        "hint": "초기 투자금을 몇 회로 나눠 매수할지 (기본: 40회)",
        "min": 2,
        "max": 200,
        "step": 1,
    },
    {
        "name": "profit_target",
        "label": "익절 목표 수익률 (%)",
        "type": "number",
        "default": 10,
        "required": False,
        "hint": "평균 매수가 대비 이 수익률 달성 시 전량 익절 (기본: 10%)",
        "min": 0.1,
        "max": 100,
        "step": 0.1,
    },
]


def run(params: dict) -> dict:
    ticker          = params["ticker"].strip().upper()
    start           = params["start_date"]
    end             = params["end_date"]
    initial_capital = float(params.get("initial_capital", 10000))
    divide_count    = int(float(params.get("divide_count", 40)))
    profit_target   = float(params.get("profit_target", 10)) / 100.0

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

    cash         = initial_capital
    qty          = 0.0
    avg_price    = 0.0
    day_count    = 0
    daily_budget = initial_capital / divide_count
    equity_list  = []
    daily_data   = []
    trades = []

    for dt, row in df.iterrows():
        close_p = float(row["Close"])
        high_p  = float(row.get("High", close_p))
        action  = "관망"

        # ── 익절 판단 (장중 고가 기준) ──────────────
        if qty > 0 and avg_price > 0:
            if (high_p / avg_price) - 1 >= profit_target:
                sell_price = avg_price * (1 + profit_target)
                trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"SELL","qty":qty,"price":sell_price,"tag":"profit-target"})
                cash      += qty * sell_price
                qty        = 0.0
                avg_price  = 0.0
                day_count  = 0
                action     = f"목표 달성 익절 (+{int(profit_target*100)}%)"

        # ── 매수 (N회차 이내 & 예수금 충분) ──────────
        if day_count < divide_count and cash >= daily_budget and action == "관망":
            buy_qty        = daily_budget / close_p
            new_total_cost = (qty * avg_price) + (buy_qty * close_p)
            trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"BUY","qty":buy_qty,"price":close_p,"tag":"installment"})
            qty           += buy_qty
            avg_price      = new_total_cost / qty
            cash          -= buy_qty * close_p
            day_count     += 1
            action         = f"{day_count}회차 분할매수"

        # ── 원금 소진(40회차) 도달 시 강제 청산 (손절 또는 강제 익절) ──────────
        if day_count >= divide_count and action != "관망":
            trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"SELL","qty":qty,"price":close_p,"tag":"cycle-liquidation"})
            cash      += qty * close_p
            qty        = 0.0
            avg_price  = 0.0
            day_count  = 0
            action     = f"{divide_count}회차 도달 전량청산"

        stock_eval   = qty * close_p
        total_equity = stock_eval + cash
        equity_list.append((dt, total_equity))

        daily_data.append({
            "date":         dt.strftime("%Y-%m-%d"),
            "close":        round(close_p, 4),
            "qty":          round(qty, 4),
            "avg_price":    round(avg_price, 4),
            "stock_eval":   round(stock_eval, 2),
            "cash":         round(cash, 2),
            "total_equity": round(total_equity, 2),
            "day_count":    int(day_count),
            "action":       action,
            "invested":     round(initial_capital, 2),
        })

    daily_data = compute_running_metrics(daily_data, df.index[0])

    equity_series = pd.Series(
        [v for _, v in equity_list],
        index=pd.DatetimeIndex([d for d, _ in equity_list]),
        name=ticker,
    )

    metrics = summarize(equity_series, initial_capital, currency)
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
