"""
성과 지표 계산 유틸

CAGR, MDD, 총 수익률, 기간 포맷 등
모든 함수는 순수 함수(pandas/numpy만 의존).
"""

from __future__ import annotations

import math
import numpy as np
import pandas as pd
from i18n import tr


# ────────────────────────────────────────────
# 핵심 지표
# ────────────────────────────────────────────

def total_return(start_value: float, end_value: float) -> float:
    """총 수익률 (%). 예: 50.0 → +50%"""
    if start_value <= 0:
        return 0.0
    return (end_value / start_value - 1) * 100


def cagr(start_value: float, end_value: float, years: float) -> float:
    """
    연평균 복리 수익률 (CAGR, %).
    years < 0.01 이면 0 반환 (기간이 너무 짧음).
    """
    if start_value <= 0 or years < 0.01:
        return 0.0
    return ((end_value / start_value) ** (1 / years) - 1) * 100


def mdd(equity_series: pd.Series) -> float:
    """
    최대 낙폭 (MDD, %). 항상 음수 또는 0으로 반환.
    equity_series: 날짜 인덱스를 가진 자산 가치 시계열
    """
    if equity_series.empty:
        return 0.0
    rolling_max = equity_series.cummax()
    drawdown    = (equity_series - rolling_max) / rolling_max * 100
    return float(drawdown.min())


def years_between(start: pd.Timestamp, end: pd.Timestamp) -> float:
    """두 날짜 사이의 연수 (소수점)"""
    delta = end - start
    return delta.days / 365.25


# ────────────────────────────────────────────
# 요약 지표 딕셔너리 생성
# ────────────────────────────────────────────

def summarize(
    equity_series: pd.Series,
    total_invested: float,
    currency: str = "USD",
) -> dict:
    """
    자산 시계열과 총 투입금으로 성과 요약 dict 반환.

    Args:
        equity_series : 날짜 인덱스, 자산 가치 (float) 시계열
        total_invested: 총 투입 원금
        currency      : "KRW" | "USD"

    Returns:
        {
            period        : "2020-01-02 ~ 2024-12-31 (5.0년)",
            total_invest  : 10000000,
            final_value   : 18500000,
            total_return  : 85.0,        # %
            cagr          : 13.1,         # %
            mdd           : -34.2,        # %
            currency      : "KRW",
        }
    """
    if equity_series.empty:
        return {}

    # NaN 제거 (전략 엔진에서 주말/공휴일 구간에 NaN이 생길 수 있음)
    equity_series = equity_series.dropna()
    if equity_series.empty:
        return {}

    start_dt   = equity_series.index[0]
    end_dt     = equity_series.index[-1]
    yrs        = years_between(start_dt, end_dt)
    final_val  = float(equity_series.iloc[-1])

    ret   = total_return(total_invested, final_val)
    c     = cagr(total_invested, final_val, yrs)
    m     = mdd(equity_series)

    period_str = (
        f"{start_dt.strftime('%Y-%m-%d')} ~ {end_dt.strftime('%Y-%m-%d')}"
        + tr(f" ({yrs:.1f}년)", f" ({yrs:.1f} yrs)")
    )

    def _sr(v, ndigits=None):
        """NaN/Inf-safe round"""
        if v is None or not math.isfinite(float(v)):
            return 0 if ndigits is None else 0.0
        return round(v) if ndigits is None else round(v, ndigits)

    return {
        "period":       period_str,
        "total_invest": _sr(total_invested),
        "final_value":  _sr(final_val),
        "total_return": _sr(ret, 2),
        "cagr":         _sr(c, 2),
        "mdd":          _sr(m, 2),
        "currency":     currency,
    }


# ────────────────────────────────────────────
# 숫자 포맷 헬퍼 (API 응답용)
# ────────────────────────────────────────────

def fmt_currency(value: float, currency: str) -> str:
    """예: 10500000 KRW → '10,500,000원' / 105000 USD → '$105,000'"""
    v = int(round(value))
    if currency == "KRW":
        return tr(f"{v:,}원", f"\u20a9{v:,}")
    return f"${v:,.0f}"


def fmt_percent(value: float, sign: bool = True) -> str:
    """예: 85.23 → '+85.23%' / -34.2 → '-34.20%'"""
    prefix = "+" if sign and value >= 0 else ""
    return f"{prefix}{value:.2f}%"


def compute_running_metrics(daily_data: list[dict], start_date: str | pd.Timestamp | None = None) -> list[dict]:
    """
    일별 데이터 리스트(daily_data)를 순회하며 각 날짜 시점별 MDD와 CAGR을 계산하여 추가합니다.

    각 dict는 'date', 'total_equity', 'invested' 필드를 포함해야 합니다.
    - cagr: 해당 시점까지의 연환산 수익률 (%)
    - mdd:  해당 시점까지의 최대 낙폭 (%)
    """
    if not daily_data:
        return daily_data

    if start_date is None and daily_data:
        start_date = daily_data[0].get("date")

    start_dt = pd.to_datetime(start_date) if isinstance(start_date, str) else start_date
    rolling_max = 0.0
    running_mdd = 0.0

    for item in daily_data:
        current_dt = pd.to_datetime(item["date"])
        equity = float(item.get("total_equity", 0.0))
        invested = float(item.get("invested", 0.0))

        # 1) MDD 계산
        if equity > rolling_max:
            rolling_max = equity
        if rolling_max > 0:
            dd = (equity - rolling_max) / rolling_max * 100
        else:
            dd = 0.0
        if dd < running_mdd:
            running_mdd = dd

        # 2) CAGR 계산
        days = (current_dt - start_dt).days if start_dt is not None else 0
        years = days / 365.25
        if years >= 0.01 and invested > 0 and equity > 0:
            current_cagr = ((equity / invested) ** (1 / years) - 1) * 100
        elif invested > 0:
            current_cagr = (equity / invested - 1) * 100
        else:
            current_cagr = 0.0

        item["cagr"] = round(current_cagr, 2)
        item["mdd"] = round(running_mdd, 2)

    return daily_data
