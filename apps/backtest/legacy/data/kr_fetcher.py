"""
한국 주식 데이터 래퍼 — pykrx 기반

반환 DataFrame 표준 컬럼:
    Date (index, DatetimeIndex)
    Open, High, Low, Close   : float (KRW)
    Volume                   : int
    Dividend                 : float (연간 DPS 기반 추정, 해당일 지급분)
    Name                     : str  (종목명, attrs)
"""

from __future__ import annotations

import logging
from datetime import date, timedelta

import pandas as pd
from pykrx import stock as krx
from i18n import tr

logger = logging.getLogger(__name__)


def _safe_ticker_name(ticker: str) -> str:
    for getter in (krx.get_market_ticker_name, getattr(krx, "get_etf_ticker_name", None)):
        if not getter:
            continue
        try:
            name = getter(ticker)
            if isinstance(name, str) and name:
                return name
        except Exception:
            pass
    return ticker


def _to_pykrx_date(d: str | date) -> str:
    """'YYYY-MM-DD' → 'YYYYMMDD' (pykrx 포맷)"""
    return str(d).replace("-", "")


def fetch(
    ticker: str,
    start: str | date,
    end: str | date,
    price_basis: str = "open",  # "open" | "close" | "prev_close"
) -> pd.DataFrame:
    """
    pykrx로 OHLCV 데이터를 가져와 표준 DataFrame을 반환.

    Args:
        ticker      : 한국 주식 6자리 코드 (예: "005930")
        start       : 시작일
        end         : 종료일
        price_basis : 매수 기준가

    Returns:
        표준 DataFrame

    Raises:
        ValueError: 데이터가 없을 때
    """
    start_str = str(start)
    end_str   = str(end)

    # prev_close 기준일 때 하루 앞 데이터도 필요
    fetch_start = start_str
    if price_basis == "prev_close":
        d = pd.Timestamp(start_str) - timedelta(days=5)
        fetch_start = d.strftime("%Y-%m-%d")

    logger.info(f"[KR] Fetching {ticker} {fetch_start} ~ {end_str}")

    from_d = _to_pykrx_date(fetch_start)
    to_d   = _to_pykrx_date(end_str)

    df = krx.get_market_ohlcv_by_date(from_d, to_d, ticker)

    if df is None or df.empty:
        raise ValueError(tr(f"데이터 없음: {ticker} ({start_str} ~ {end_str})",
                            f"No data: {ticker} ({start_str} ~ {end_str})"))

    df.index = pd.to_datetime(df.index)
    df.index.name = "Date"

    # pykrx 컬럼명 → 표준 컬럼명
    col_map = {
        "시가": "Open",
        "고가": "High",
        "저가": "Low",
        "종가": "Close",
        "거래량": "Volume",
    }
    df = df.rename(columns=col_map)

    # 필요 컬럼 확보
    for col in ["Open", "High", "Low", "Close", "Volume"]:
        if col not in df.columns:
            raise ValueError(tr(f"컬럼 없음: {col} (티커: {ticker})",
                             f"Missing column: {col} (ticker: {ticker})"))

    df["Volume"] = df["Volume"].fillna(0).astype(int)

    # 배당 데이터 (pykrx 배당 API)
    df["Dividend"] = _fetch_dividends(ticker, from_d, to_d, df.index)

    df = df[["Open", "High", "Low", "Close", "Volume", "Dividend"]].copy()

    # 매수 기준가 컬럼 추가
    if price_basis == "prev_close":
        df["BuyPrice"] = df["Close"].shift(1)
        df = df[df.index >= pd.Timestamp(start_str)]
    elif price_basis == "close":
        df["BuyPrice"] = df["Close"]
    else:
        df["BuyPrice"] = df["Open"]

    df["BuyPrice"] = df["BuyPrice"].ffill()

    name = _safe_ticker_name(ticker)
    df.attrs["name"]     = name
    df.attrs["currency"] = "KRW"

    logger.info(f"[KR] {ticker}: {len(df)}행 로드 완료 (이름: {df.attrs['name']})")
    return df


def _fetch_dividends(
    ticker: str,
    from_d: str,
    to_d: str,
    index: pd.DatetimeIndex,
) -> pd.Series:
    """
    pykrx의 배당 데이터를 가져와 날짜 인덱스에 맞춰 반환.
    배당 데이터가 없으면 0으로 채움.
    """
    div_series = pd.Series(0.0, index=index, name="Dividend")
    try:
        div_df = krx.get_market_dividend_by_date(from_d, to_d, ticker)
        if div_df is not None and not div_df.empty:
            div_df.index = pd.to_datetime(div_df.index)
            # 배당금 컬럼명 탐색 (pykrx 버전에 따라 다를 수 있음)
            div_col = None
            for candidate in ["현금배당금", "주당배당금", "DPS", "배당금"]:
                if candidate in div_df.columns:
                    div_col = candidate
                    break
            if div_col:
                aligned = div_df[div_col].reindex(index).fillna(0.0)
                div_series = aligned
    except Exception as e:
        logger.debug(f"[KR] 배당 데이터 조회 실패 ({ticker}): {e}")
    return div_series


def fetch_info(ticker: str) -> dict:
    """
    티커 기본 정보 반환. 프론트 티커 입력 검증용.
    """
    try:
        name = _safe_ticker_name(ticker)

        # 최근 1거래일 종가
        today   = pd.Timestamp.now().strftime("%Y%m%d")
        week_ago = (pd.Timestamp.now() - timedelta(days=7)).strftime("%Y%m%d")
        df = krx.get_market_ohlcv_by_date(week_ago, today, ticker)
        last_price = int(df["종가"].iloc[-1]) if df is not None and not df.empty else None

        return {
            "ticker":     ticker,
            "name":       name,
            "currency":   "KRW",
            "market":     "KR",
            "last_price": last_price,
            "valid":      True,
        }
    except Exception as e:
        return {"ticker": ticker, "valid": False, "error": str(e)}
