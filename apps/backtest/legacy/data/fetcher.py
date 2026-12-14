"""
통합 데이터 Fetcher — 단일 진입점

티커 국적을 자동 감지하여 yfinance(US) 또는 pykrx(KR)로 라우팅.

사용 예시:
    from data.fetcher import fetch, fetch_info

    df = fetch("AAPL", "2020-01-01", "2024-12-31")
    df = fetch("005930", "2020-01-01", "2024-12-31", price_basis="open")
    info = fetch_info("AAPL")
"""

from __future__ import annotations

import logging
from datetime import date

import pandas as pd

from data.detector import detect_market, resolve_fee, default_currency

logger = logging.getLogger(__name__)


def fetch(
    ticker: str,
    start: str | date,
    end: str | date,
    price_basis: str = "open",
    fee_rate: float | None = None,
) -> pd.DataFrame:
    """
    티커 국적 자동 감지 후 해당 fetcher로 데이터 조회.

    Args:
        ticker      : 주식 티커 (미국: "AAPL" / 한국: "005930")
        start       : 시작일 "YYYY-MM-DD"
        end         : 종료일 "YYYY-MM-DD"
        price_basis : 매수 기준가 "open" | "close" | "prev_close"
        fee_rate    : 수수료율 (%). None이면 국적 기본값 자동 적용

    Returns:
        표준 DataFrame:
            index  : Date (DatetimeIndex)
            columns: Open, High, Low, Close, Volume, Dividend, BuyPrice
            attrs  : name(str), currency(str), market(str), fee_rate(float)
    """
    ticker  = ticker.strip().upper()
    market  = detect_market(ticker)
    fee     = resolve_fee(ticker, fee_rate)

    if market == "KR":
        from data.kr_fetcher import fetch as kr_fetch
        df = kr_fetch(ticker, start, end, price_basis)
    elif market == "HL":
        from data.hyperliquid_fetcher import fetch as hl_fetch
        df = hl_fetch(ticker, start, end, price_basis)
    else:
        from data.us_fetcher import fetch as us_fetch
        df = us_fetch(ticker, start, end, price_basis)

    # 공통 메타데이터 추가
    df.attrs.setdefault("name", ticker)
    df.attrs.setdefault("currency", default_currency(ticker))
    df.attrs["market"]   = market
    df.attrs["fee_rate"] = fee
    df.attrs["ticker"]   = ticker

    return df


def fetch_multi(
    tickers: list[str],
    start: str | date,
    end: str | date,
    price_basis: str = "open",
    fee_rate: float | None = None,
) -> dict[str, pd.DataFrame]:
    """
    복수 티커 일괄 조회. 포트폴리오 비교용.

    Returns:
        { "AAPL": DataFrame, "005930": DataFrame, ... }
    """
    result = {}
    for ticker in tickers:
        try:
            result[ticker.upper()] = fetch(ticker, start, end, price_basis, fee_rate)
        except Exception as e:
            logger.error(f"티커 {ticker} 조회 실패: {e}")
            raise ValueError(f"{ticker}: {e}") from e
    return result


def fetch_info(ticker: str) -> dict:
    """
    티커 기본 정보 반환 (종목명, 통화, 현재가, 유효 여부).
    프론트엔드 티커 입력 실시간 검증용.

    Returns:
        {
            "ticker": str,
            "name": str,
            "currency": str,
            "market": "KR" | "US",
            "last_price": float | None,
            "valid": bool,
            "error": str (valid=False일 때만)
        }
    """
    ticker = ticker.strip().upper()
    market = detect_market(ticker)

    if market == "KR":
        from data.kr_fetcher import fetch_info as kr_info
        return kr_info(ticker)
    elif market == "HL":
        from data.hyperliquid_fetcher import fetch_info as hl_info
        return hl_info(ticker)
    else:
        from data.us_fetcher import fetch_info as us_info
        return us_info(ticker)


def align_to_trading_days(
    dfs: dict[str, pd.DataFrame],
) -> dict[str, pd.DataFrame]:
    """
    복수 티커 DataFrame을 공통 거래일 기준으로 정렬.
    한미 혼합 포트폴리오에서 날짜 불일치를 해소.
    """
    if not dfs:
        return dfs

    # 공통 날짜 = 모든 티커에 존재하는 날짜의 합집합 (ffill로 보완)
    all_dates = sorted(set().union(*[df.index for df in dfs.values()]))
    idx = pd.DatetimeIndex(all_dates)

    aligned = {}
    for ticker, df in dfs.items():
        df2 = df.reindex(idx).ffill()
        df2.attrs = df.attrs
        aligned[ticker] = df2

    return aligned
