"""
미국 주식 데이터 래퍼 — yfinance 기반

반환 DataFrame 표준 컬럼:
    Date (index, DatetimeIndex)
    Open, High, Low, Close   : float (USD)
    Volume                   : int
    Dividend                 : float (해당 날짜에 지급된 배당금/주)
    Name                     : str  (종목명, 메타데이터)
"""

from __future__ import annotations

import logging
from datetime import date, timedelta

import pandas as pd
import yfinance as yf
from i18n import tr

logger = logging.getLogger(__name__)


def fetch(
    ticker: str,
    start: str | date,
    end: str | date,
    price_basis: str = "open",   # "open" | "close" | "prev_close"
) -> pd.DataFrame:
    """
    yfinance로 OHLCV + 배당 데이터를 가져와 표준 DataFrame을 반환.

    Args:
        ticker      : 미국 주식 티커 (예: "AAPL", "SPY")
        start       : 시작일 "YYYY-MM-DD" 또는 date 객체
        end         : 종료일 "YYYY-MM-DD" 또는 date 객체
        price_basis : 매수 기준가 ("open" | "close" | "prev_close")

    Returns:
        표준 DataFrame (Date index, Open/High/Low/Close/Volume/Dividend 컬럼)

    Raises:
        ValueError: 데이터가 없을 때
    """
    start_str = str(start)
    end_str   = str(end)

    # prev_close 기준일 때는 하루 앞 데이터도 필요
    fetch_start = start_str
    if price_basis == "prev_close":
        d = pd.Timestamp(start_str) - timedelta(days=5)  # 주말 여유
        fetch_start = d.strftime("%Y-%m-%d")

    logger.info(f"[US] Fetching {ticker} {fetch_start} ~ {end_str}")

    t = yf.Ticker(ticker)
    df = t.history(start=fetch_start, end=end_str, auto_adjust=True)

    if df.empty:
        raise ValueError(tr(f"데이터 없음: {ticker} ({start_str} ~ {end_str})",
                            f"No data: {ticker} ({start_str} ~ {end_str})"))

    df.index = pd.to_datetime(df.index).tz_localize(None)
    df.index.name = "Date"

    # 배당 컬럼 정규화
    if "Dividends" in df.columns:
        df = df.rename(columns={"Dividends": "Dividend"})
    else:
        df["Dividend"] = 0.0

    # 표준 컬럼만 남기기
    df = df[["Open", "High", "Low", "Close", "Volume", "Dividend"]].copy()
    df["Volume"] = df["Volume"].fillna(0).astype(int)
    df["Dividend"] = df["Dividend"].fillna(0.0)

    # prev_close 처리: start 이전 날 데이터를 다음날의 prev_close로 shift
    if price_basis == "prev_close":
        df["BuyPrice"] = df["Close"].shift(1)
        # start 이전 데이터 제거
        df = df[df.index >= pd.Timestamp(start_str)]
    elif price_basis == "close":
        df["BuyPrice"] = df["Close"]
    else:  # open (default)
        df["BuyPrice"] = df["Open"]

    df["BuyPrice"] = df["BuyPrice"].ffill()

    # 종목명 메타데이터
    try:
        info = t.fast_info
        df.attrs["name"]     = getattr(info, "long_name", ticker) or ticker
        df.attrs["currency"] = getattr(info, "currency", "USD") or "USD"
    except Exception:
        df.attrs["name"]     = ticker
        df.attrs["currency"] = "USD"

    logger.info(f"[US] {ticker}: {len(df)}행 로드 완료 (이름: {df.attrs['name']})")
    return df


def fetch_info(ticker: str) -> dict:
    """
    티커 기본 정보 반환 (종목명, 통화, 현재가 등).
    프론트 티커 입력 검증용.
    """
    try:
        t    = yf.Ticker(ticker)
        info = t.fast_info
        return {
            "ticker":   ticker.upper(),
            "name":     getattr(info, "long_name", ticker) or ticker,
            "currency": getattr(info, "currency", "USD") or "USD",
            "market":   "US",
            "last_price": getattr(info, "last_price", None),
            "valid":    True,
        }
    except Exception as e:
        return {"ticker": ticker, "valid": False, "error": str(e)}
