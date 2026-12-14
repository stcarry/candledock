"""
티커 국적 자동 감지 모듈

규칙:
- 숫자 6자리 (예: 005930, 035420) → 한국 (KOSPI/KOSDAQ)
- 그 외 영문/특수문자 포함 → 미국 (yfinance)
"""

import os
import re

def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


# 기본 수수료율 (%)
DEFAULT_FEE_KR = _env_float("DEFAULT_FEE_KR", 0.015)
DEFAULT_FEE_US = _env_float("DEFAULT_FEE_US", 0.100)
DEFAULT_FEE_HL = _env_float("DEFAULT_FEE_HL", 0.035)

# 한국 주식 티커: 숫자만으로 구성된 6자리
_KR_PATTERN = re.compile(r"^\d{6}$")


def detect_market(ticker: str) -> str:
    """
    티커 문자열로 시장 판별.

    Returns:
        "KR" | "US" | "HL"
    """
    ticker = ticker.strip()
    if ticker.upper().startswith("HL:"):
        return "HL"
    return "KR" if _KR_PATTERN.match(ticker) else "US"


def is_korean(ticker: str) -> bool:
    return detect_market(ticker) == "KR"


def default_fee(ticker: str) -> float:
    """티커 국적에 따른 기본 수수료율 반환 (%)"""
    market = detect_market(ticker)
    if market == "HL": return DEFAULT_FEE_HL
    if market == "KR": return DEFAULT_FEE_KR
    return DEFAULT_FEE_US


def default_currency(ticker: str) -> str:
    market = detect_market(ticker)
    if market == "HL": return "USDC"
    if market == "KR": return "KRW"
    return "USD"


def resolve_fee(ticker: str, user_fee: float | None) -> float:
    """
    사용자가 입력한 수수료율이 있으면 그대로 사용,
    없으면(None) 국적 기본값 반환.
    """
    if user_fee is not None:
        return float(user_fee)
    return default_fee(ticker)
