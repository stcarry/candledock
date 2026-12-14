"""
일반 전략 백테스트 엔진

거치식 (buy_hold) : 시작일에 전액 매수 후 종료일까지 보유
적립식 (accumulate): 매수 주기마다 일정 금액씩 분할 매수

두 전략 모두 아래를 지원:
- 복수 티커 (포트폴리오 비교)
- 배당금 재투자
- 수수료 반영
- 벤치마크 비교
"""

from __future__ import annotations

import logging
from datetime import date

import numpy as np
import pandas as pd

from data.fetcher import fetch, fetch_multi, align_to_trading_days
from data.detector import resolve_fee, default_currency
from utils.metrics import summarize, compute_running_metrics
from i18n import tr
from ._meta import no_data_error, start_adjusted_notice_multi

logger = logging.getLogger(__name__)

# 매수 주기 → pandas offset alias
FREQ_MAP = {
    "1D": "B",    # 매 영업일
    "1W": "W-MON",
    "2W": "2W-MON",
    "4W": "4W-MON",
}


# ════════════════════════════════════════════
# 거치식 (Buy & Hold)
# ════════════════════════════════════════════

def run_buy_hold(
    tickers:           list[str],
    start:             str,
    end:               str,
    amounts:           list[float],
    fee_rate:          float | None = None,
    price_basis:       str = "open",
    reinvest_dividend: bool = False,
    benchmark_ticker:  str | None = None,
    currency:          str = "auto",
) -> dict:
    """
    거치식 백테스트 실행.

    Args:
        tickers          : 주식 티커 리스트
        start            : 시작일 "YYYY-MM-DD"
        end              : 종료일 "YYYY-MM-DD"
        amounts          : 티커별 초기 매입금액 리스트 (tickers와 동일 순서)
        fee_rate         : 수수료율 (%). None → 국적 기본값
        price_basis      : 매수 기준가
        reinvest_dividend: 배당 재투자 여부
        benchmark_ticker : 벤치마크 티커 (None = 비교 안 함)
        currency         : "auto" | "KRW" | "USD"
    """
    tickers = [t.strip().upper() for t in tickers]

    # 금액 길이 보정 (부족하면 0으로 패딩)
    while len(amounts) < len(tickers):
        amounts.append(0.0)

    # 데이터 로드
    dfs = fetch_multi(tickers, start, end, price_basis, fee_rate)

    # ── 기간 자동 조정 로직 ──────────────────────
    requested_start = pd.Timestamp(start)
    actual_starts = [df.index.min() for df in dfs.values()]
    latest_start  = max(actual_starts)

    notices = []
    if latest_start > requested_start:
        # 어떤 티커 때문에 늦어졌는지 확인
        delayed_tickers = [t for t, df in dfs.items() if df.index.min() == latest_start]
        notice_msg = start_adjusted_notice_multi(delayed_tickers, start, latest_start.strftime('%Y-%m-%d'))
        notices.append(notice_msg)

        # 모든 데이터프레임을 새로운 시작일 이후로 슬라이싱
        for t in dfs:
            dfs[t] = dfs[t][dfs[t].index >= latest_start]

    dfs = align_to_trading_days(dfs)

    results = []
    for i, (ticker, df) in enumerate(dfs.items()):
        fee    = df.attrs.get("fee_rate", resolve_fee(ticker, fee_rate))
        cur    = df.attrs.get("currency", default_currency(ticker)) if currency == "auto" else currency
        result = _simulate_buy_hold(ticker, df, amounts[i], fee, reinvest_dividend, cur)
        results.append(result)

    # ── 포트폴리오 합산 (2개 이상일 때) ────────────────
    if len(results) > 1:
        portfolio_equity = pd.Series(0.0, index=results[0]["equity_series"].index)
        total_invested   = 0.0
        for res in results:
            portfolio_equity = portfolio_equity.add(res["equity_series"], fill_value=0)
            total_invested  += res["metrics"]["total_invest"]

        portfolio_metrics = summarize(portfolio_equity, total_invested, results[0]["currency"])

        # 포트폴리오 일별 데이터 생성
        portfolio_daily = []
        for dt_idx in portfolio_equity.index:
            dt_str = dt_idx.strftime("%Y-%m-%d")
            total_eq = float(portfolio_equity.loc[dt_idx])
            portfolio_daily.append({
                "date":         dt_str,
                "total_equity": round(total_eq, 2),
                "invested":     round(total_invested, 2),
            })
        portfolio_daily = compute_running_metrics(portfolio_daily, latest_start)

        portfolio_result = {
            "ticker":        "Portfolio",
            "name":          tr("종합 포트폴리오", "Combined portfolio"),
            "equity_series": portfolio_equity,
            "metrics":       portfolio_metrics,
            "trades":        [],
            "daily_data":    portfolio_daily,
            "currency":      results[0]["currency"],
        }
        results.insert(0, portfolio_result)

    # 벤치마크
    benchmark = None
    if benchmark_ticker:
        try:
            total_amount = sum(amounts)
            # 벤치마크도 조정된 시작일 적용
            adjusted_start = latest_start.strftime("%Y-%m-%d")
            bdf    = fetch(benchmark_ticker, adjusted_start, end, price_basis)
            bfee   = bdf.attrs.get("fee_rate", 0.0)
            bcur   = bdf.attrs.get("currency", "USD")
            benchmark = _simulate_buy_hold(
                benchmark_ticker, bdf, total_amount, bfee, False, bcur
            )
        except Exception as e:
            logger.warning(tr(f"벤치마크 로드 실패 ({benchmark_ticker}): {e}", f"Failed to load benchmark ({benchmark_ticker}): {e}"))

    return {"results": results, "benchmark": benchmark, "notices": notices}


def _simulate_buy_hold(
    ticker: str,
    df: pd.DataFrame,
    amount: float,
    fee_rate: float,
    reinvest_dividend: bool,
    currency: str,
) -> dict:
    """단일 티커 거치식 시뮬레이션"""
    if df.empty:
        raise ValueError(no_data_error(ticker))

    buy_price = float(df["BuyPrice"].iloc[0])
    fee_cost  = amount * (fee_rate / 100)
    invest    = amount - fee_cost
    shares    = invest / buy_price if buy_price > 0 else 0.0

    execution_trades = [{"date":df.index[0].strftime("%Y-%m-%d"),"action":"BUY","qty":shares,"price":buy_price,"fee":fee_cost}] if shares>0 else []
    cash      = 0.0
    total_invested = amount

    equity_list = []
    daily_data  = []

    for dt, row in df.iterrows():
        # 배당 재투자
        if reinvest_dividend and row["Dividend"] > 0:
            div_cash = shares * row["Dividend"]
            reinvest_cost = div_cash * (fee_rate / 100)
            new_shares = (div_cash - reinvest_cost) / row["Close"] if row["Close"] > 0 else 0
            execution_trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"BUY","qty":new_shares,"price":float(row["Close"]),"fee":float(reinvest_cost),"tag":"dividend-reinvest"})
            shares += new_shares
            cash   += 0.0  # 전액 재투자

        close_p    = float(row["Close"])
        stock_eval = shares * close_p
        equity     = stock_eval + cash
        equity_list.append((dt, equity))

        daily_data.append({
            "date":         dt.strftime("%Y-%m-%d"),
            "close":        round(close_p, 4),
            "shares":       round(shares, 4),
            "stock_eval":   round(stock_eval, 2),
            "cash":         round(cash, 2),
            "total_equity": round(equity, 2),
            "invested":     round(total_invested, 2),
        })

    daily_data = compute_running_metrics(daily_data, df.index[0])

    equity_series = pd.Series(
        [e for _, e in equity_list],
        index=pd.DatetimeIndex([d for d, _ in equity_list]),
        name=ticker,
    )

    metrics = summarize(equity_series, total_invested, currency)
    metrics["name"] = df.attrs.get("name", ticker)

    trades = [{
        "date":   df.index[0].strftime("%Y-%m-%d"),
        "action": tr("매수", "Buy"),
        "price":  round(buy_price, 4),
        "shares": round(shares, 6),
        "amount": round(amount),
        "fee":    round(fee_cost, 2),
    }]

    return {
        "ticker":        ticker,
        "name":          df.attrs.get("name", ticker),
        "equity_series": equity_series,
        "metrics":       metrics,
        "trades":        trades,
        "execution_trades": execution_trades,
        "daily_data":    daily_data,
        "currency":      currency,
    }


# ════════════════════════════════════════════
# 적립식 (Accumulate)
# ════════════════════════════════════════════

def run_accumulate(
    tickers:            list[str],
    start:              str,
    end:                str,
    periodic_amounts:   list[float],
    frequency:          str = "1W",
    seed_amount:        float = 0.0,
    fee_rate:           float | None = None,
    price_basis:        str = "open",
    reinvest_dividend:  bool = False,
    benchmark_ticker:   str | None = None,
    currency:           str = "auto",
) -> dict:
    """
    적립식 백테스트 실행.

    Args:
        periodic_amounts : 티커별 1회차 적립 금액 리스트
        frequency        : 매수 주기 ("1D" | "1W" | "2W" | "4W")
        seed_amount      : 초기 거치 금액 합계 (티커 수로 균등 배분)
        나머지 인자는 run_buy_hold 와 동일
    """
    tickers = [t.strip().upper() for t in tickers]

    # 금액 길이 보정
    while len(periodic_amounts) < len(tickers):
        periodic_amounts.append(0.0)

    per_ticker_seed = seed_amount / len(tickers) if seed_amount else 0.0

    dfs = fetch_multi(tickers, start, end, price_basis, fee_rate)

    # ── 기간 자동 조정 로직 ──────────────────────
    requested_start = pd.Timestamp(start)
    actual_starts = [df.index.min() for df in dfs.values()]
    latest_start  = max(actual_starts)

    notices = []
    if latest_start > requested_start:
        delayed_tickers = [t for t, df in dfs.items() if df.index.min() == latest_start]
        notice_msg = start_adjusted_notice_multi(delayed_tickers, start, latest_start.strftime('%Y-%m-%d'))
        notices.append(notice_msg)
        for t in dfs:
            dfs[t] = dfs[t][dfs[t].index >= latest_start]

    dfs = align_to_trading_days(dfs)

    results = []
    for i, (ticker, df) in enumerate(dfs.items()):
        fee    = df.attrs.get("fee_rate", resolve_fee(ticker, fee_rate))
        cur    = df.attrs.get("currency", default_currency(ticker)) if currency == "auto" else currency
        result = _simulate_accumulate(
            ticker, df, periodic_amounts[i], frequency,
            per_ticker_seed, fee, reinvest_dividend, cur,
        )
        results.append(result)

    # ── 포트폴리오 합산 (2개 이상일 때) ────────────────
    if len(results) > 1:
        portfolio_equity = pd.Series(0.0, index=results[0]["equity_series"].index)
        total_invested   = 0.0
        for res in results:
            portfolio_equity = portfolio_equity.add(res["equity_series"], fill_value=0)
            total_invested  += res["metrics"]["total_invest"]

        portfolio_metrics = summarize(portfolio_equity, total_invested, results[0]["currency"])

        # 포트폴리오 일별 데이터 생성
        portfolio_daily = []
        for dt_idx in portfolio_equity.index:
            dt_str = dt_idx.strftime("%Y-%m-%d")
            total_eq = float(portfolio_equity.loc[dt_idx])
            portfolio_daily.append({
                "date":         dt_str,
                "total_equity": round(total_eq, 2),
                "invested":     round(total_invested, 2),
            })
        portfolio_daily = compute_running_metrics(portfolio_daily, latest_start)

        portfolio_result = {
            "ticker":        "Portfolio",
            "name":          tr("종합 포트폴리오", "Combined portfolio"),
            "equity_series": portfolio_equity,
            "metrics":       portfolio_metrics,
            "trades":        [],
            "daily_data":    portfolio_daily,
            "currency":      results[0]["currency"],
        }
        results.insert(0, portfolio_result)

    benchmark = None
    if benchmark_ticker:
        try:
            # 조정된 시작일 적용
            adjusted_start_str = latest_start.strftime("%Y-%m-%d")
            bdf  = fetch(benchmark_ticker, adjusted_start_str, end, price_basis)
            bfee = bdf.attrs.get("fee_rate", 0.0)
            bcur = bdf.attrs.get("currency", "USD")
            # 벤치마크: 전체 총 투입금 기준 거치식 비교
            n_periods = _count_periods(latest_start, pd.Timestamp(end), frequency)
            total_est = sum(periodic_amounts) * n_periods + seed_amount
            benchmark = _simulate_buy_hold(
                benchmark_ticker, bdf, total_est, bfee, False, bcur
            )
        except Exception as e:
            logger.warning(tr(f"벤치마크 로드 실패 ({benchmark_ticker}): {e}", f"Failed to load benchmark ({benchmark_ticker}): {e}"))

    return {"results": results, "benchmark": benchmark, "notices": notices}


def _simulate_accumulate(
    ticker:            str,
    df:                pd.DataFrame,
    periodic_amount:   float,
    frequency:         str,
    seed_amount:       float,
    fee_rate:          float,
    reinvest_dividend: bool,
    currency:          str,
) -> dict:
    """단일 티커 적립식 시뮬레이션"""
    if df.empty:
        raise ValueError(no_data_error(ticker))

    # 매수 예정일 생성 (거래일과 교차하여 실제 거래일로 snap)
    offset      = FREQ_MAP.get(frequency, "W-MON")
    buy_dates_raw = pd.date_range(start=df.index[0], end=df.index[-1], freq=offset)

    # 실제 거래일로 snap (가장 가까운 다음 거래일)
    trading_days = df.index
    buy_dates = []
    for bd in buy_dates_raw:
        candidates = trading_days[trading_days >= bd]
        if not candidates.empty:
            buy_dates.append(candidates[0])
    buy_dates = sorted(set(buy_dates))

    shares         = 0.0
    cash           = 0.0
    total_invested = 0.0
    trades         = []
    execution_trades = []
    equity_list    = []
    daily_data     = []

    # 초기 거치 매수
    is_initial_day = True
    if seed_amount > 0:
        bp       = float(df.loc[df.index[0], "BuyPrice"])
        fee_cost = seed_amount * (fee_rate / 100)
        invest   = seed_amount - fee_cost
        new_sh   = invest / bp if bp > 0 else 0
        execution_trades.append({"date":df.index[0].strftime("%Y-%m-%d"),"action":"BUY","qty":new_sh,"price":bp,"fee":fee_cost})
        shares        += new_sh
        total_invested += seed_amount
        trades.append({
            "date":   df.index[0].strftime("%Y-%m-%d"),
            "action": tr("초기매수", "Initial buy"),
            "price":  round(bp, 4),
            "shares": round(new_sh, 6),
            "amount": round(seed_amount),
            "fee":    round(fee_cost, 2),
        })

    for dt, row in df.iterrows():
        action_desc = ""
        if is_initial_day and seed_amount > 0:
            action_desc = tr("초기매수", "Initial buy")
        is_initial_day = False

        # 정기 매수
        if dt in buy_dates:
            bp       = float(row["BuyPrice"])
            fee_cost = periodic_amount * (fee_rate / 100)
            invest   = periodic_amount - fee_cost
            new_sh   = invest / bp if bp > 0 else 0
            execution_trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"BUY","qty":new_sh,"price":bp,"fee":fee_cost})
            shares        += new_sh
            total_invested += periodic_amount
            recurring_label = tr("적립매수", "Recurring buy")
            action_desc   = recurring_label if not action_desc else f"{action_desc} + {recurring_label}"
            trades.append({
                "date":   dt.strftime("%Y-%m-%d"),
                "action": recurring_label,
                "price":  round(bp, 4),
                "shares": round(new_sh, 6),
                "amount": round(periodic_amount),
                "fee":    round(fee_cost, 2),
            })

        # 배당 재투자
        if reinvest_dividend and shares > 0 and row["Dividend"] > 0:
            div_cash     = shares * row["Dividend"]
            reinvest_cost = div_cash * (fee_rate / 100)
            new_sh       = (div_cash - reinvest_cost) / row["Close"] if row["Close"] > 0 else 0
            execution_trades.append({"date":dt.strftime("%Y-%m-%d"),"action":"BUY","qty":new_sh,"price":float(row["Close"]),"fee":float(reinvest_cost),"tag":"dividend-reinvest"})
            shares += new_sh

        close_p    = float(row["Close"])
        stock_eval = shares * close_p
        equity     = stock_eval + cash
        equity_list.append((dt, equity))

        daily_data.append({
            "date":         dt.strftime("%Y-%m-%d"),
            "close":        round(close_p, 4),
            "shares":       round(shares, 4),
            "stock_eval":   round(stock_eval, 2),
            "cash":         round(cash, 2),
            "total_equity": round(equity, 2),
            "invested":     round(total_invested, 2),
            "action":       action_desc,
        })

    daily_data = compute_running_metrics(daily_data, df.index[0])

    equity_series = pd.Series(
        [e for _, e in equity_list],
        index=pd.DatetimeIndex([d for d, _ in equity_list]),
        name=ticker,
    )

    metrics = summarize(equity_series, total_invested, currency)
    metrics["name"] = df.attrs.get("name", ticker)

    return {
        "ticker":        ticker,
        "name":          df.attrs.get("name", ticker),
        "equity_series": equity_series,
        "metrics":       metrics,
        "trades":        trades,
        "execution_trades": execution_trades,
        "daily_data":    daily_data,
        "currency":      currency,
    }


def _count_periods(start: pd.Timestamp, end: pd.Timestamp, frequency: str) -> int:
    """예상 매수 횟수 추정 (벤치마크 투입금 계산용)"""
    offset = FREQ_MAP.get(frequency, "W-MON")
    dates  = pd.date_range(start=start, end=end, freq=offset)
    return len(dates)
