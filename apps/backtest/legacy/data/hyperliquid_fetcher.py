from __future__ import annotations

import logging
import requests
import pandas as pd
from datetime import datetime
import time
from i18n import tr

logger = logging.getLogger(__name__)

# Hyperliquid API Endpoint
HL_INFO_URL = "https://api.hyperliquid.xyz/info"

def fetch(ticker: str, start: str, end: str, price_basis: str = "open") -> pd.DataFrame:
    # Remove HL: prefix if present
    coin = ticker.replace("HL:", "").replace("hl:", "").strip().upper()

    try:
        start_dt = pd.to_datetime(start)
        end_dt = pd.to_datetime(end)

        # Add a day to end_dt to include the whole day
        end_dt = end_dt.replace(hour=23, minute=59, second=59)

        start_ts = int(start_dt.timestamp() * 1000)
        end_ts = int(end_dt.timestamp() * 1000)
    except ValueError as e:
        logger.error(f"Date conversion error for {ticker}: {e}")
        raise ValueError(tr(f"잘못된 날짜 형식입니다: {e}", f"Invalid date format: {e}"))

    payload = {
        "type": "candleSnapshot",
        "req": {
            "coin": coin,
            "interval": "1d",
            "startTime": start_ts,
            "endTime": end_ts
        }
    }

    try:
        res = requests.post(HL_INFO_URL, json=payload, timeout=10)
        res.raise_for_status()
        data = res.json()
    except requests.exceptions.HTTPError as e:
        if res.status_code == 500:
            raise ValueError(tr(f"지원하지 않는 코인이거나 잘못된 심볼입니다 ({coin}).", f"Unsupported coin or invalid symbol ({coin})."))
        else:
            raise ValueError(tr(f"Hyperliquid API 통신 오류 ({res.status_code})", f"Hyperliquid API communication error ({res.status_code})"))
    except Exception as e:
        logger.error(f"Hyperliquid API error for {coin}: {e}")
        raise ValueError(tr(f"Hyperliquid API 조회 실패 ({coin}): {e}", f"Hyperliquid API request failed ({coin}): {e}"))

    if not data or not isinstance(data, list):
        df = pd.DataFrame(columns=["Open", "High", "Low", "Close", "Volume"])
        df.index.name = "Date"
        return df

    records = []
    for c in data:
        # t = start time of candle
        dt = datetime.fromtimestamp(c["t"] / 1000.0)

        records.append({
            "Date": dt.strftime("%Y-%m-%d"),
            "Open": float(c["o"]),
            "High": float(c["h"]),
            "Low": float(c["l"]),
            "Close": float(c["c"]),
            "Volume": float(c["v"])
        })

    df = pd.DataFrame(records)
    if df.empty:
        df = pd.DataFrame(columns=["Date", "Open", "High", "Low", "Close", "Volume"])
        df.set_index("Date", inplace=True)
        return df

    df["Date"] = pd.to_datetime(df["Date"])
    df.set_index("Date", inplace=True)
    df.sort_index(inplace=True)

    if price_basis == "open":
        df["BuyPrice"] = df["Open"]
    elif price_basis == "close":
        df["BuyPrice"] = df["Close"]
    elif price_basis == "prev_close":
        df["BuyPrice"] = df["Close"].shift(1).bfill()
    else:
        df["BuyPrice"] = df["Open"]

    df["Dividend"] = 0.0

    return df

def fetch_info(ticker: str) -> dict:
    coin = ticker.replace("HL:", "").replace("hl:", "").strip().upper()
    return {
        "ticker": ticker,
        "name": coin,
        "currency": "USDC",
        "market": "HL",
        "last_price": None,
        "valid": True
    }
