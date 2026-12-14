# -*- coding: utf-8 -*-
"""
텔레그램 알림 메시지 파서
- Laore_VR 메시지 파싱
- Laore_Infinite_Buy 메시지 파싱
"""
import re
from datetime import datetime


def detect_strategy(text: str) -> str | None:
    """메시지에서 전략 유형 감지"""
    if "[Laore_VR]" in text:
        return "vr"
    if "현재 상태]" in text and ("회차" in text or "보유수량" in text):
        return "infinite"
    if "[Laore_Infinite_Buy]" in text:
        return "infinite"
    return None


def parse_vr_message(text: str) -> dict | None:
    """
    Laore_VR 텔레그램 알림 메시지를 파싱.

    예시 메시지:
        [Laore_VR] 사이클 #1 / Day 5
        모드: accumulate
        ────────────
        V(목표): $6498.82
        ...
    """
    if "[Laore_VR]" not in text:
        return None

    data = {"strategy": "vr", "ticker": "TQQQ"}

    # 사이클/Day 추출
    m = re.search(r'사이클\s*#(\d+)\s*/\s*Day\s*(\d+)', text)
    if m:
        data["cycle_number"] = int(m.group(1))
        data["cycle_day"] = int(m.group(2))

    # 모드
    m = re.search(r'모드:\s*(\w+)', text)
    if m:
        data["mode"] = m.group(1)

    # 숫자 필드들
    float_patterns = {
        "V": r'V\(목표\):\s*\$([0-9,.]+)',
        "min_band": r'최소밴드:\s*\$([0-9,.]+)',
        "max_band": r'최대밴드:\s*\$([0-9,.]+)',
        "current_price": r'현재가:\s*\$([0-9,.]+)',
        "stock_eval": r'평가금:\s*\$([0-9,.]+)',
        "Pool": r'Pool:\s*\$([0-9,.]+)',
    }
    for key, pattern in float_patterns.items():
        m = re.search(pattern, text)
        if m:
            data[key] = float(m.group(1).replace(",", ""))

    # 정수 필드
    m = re.search(r'보유:\s*(\d+)주', text)
    if m:
        data["current_qty"] = int(m.group(1))

    # 주문 건수
    m = re.search(r'매도 주문:\s*(\d+)/(\d+)건', text)
    if m:
        data["sell_orders"] = int(m.group(1))
        data["sell_total"] = int(m.group(2))

    m = re.search(r'매수 주문:\s*(\d+)/(\d+)건', text)
    if m:
        data["buy_orders"] = int(m.group(1))
        data["buy_total"] = int(m.group(2))

    data["new_cycle"] = "새 사이클 시작" in text

    return data


def parse_infinite_message(text: str) -> dict | None:
    """
    Laore_Infinite_Buy 텔레그램 알림 메시지를 파싱.

    예시 메시지:
        [SOXL 현재 상태]
        - 회차: 8회차
        - 보유수량: 45주
        - 평단가: $22.50
        - 현재가: $24.80
        - 수익률: 10.22%
    """
    data = {"strategy": "infinite"}

    # 티커 추출
    m = re.search(r'\[(\w+)\s*현재 상태\]', text)
    if m:
        data["ticker"] = m.group(1)
    else:
        data["ticker"] = "SOXL"

    # 회차
    m = re.search(r'회차:\s*(\d+)회차', text)
    if m:
        data["tranche_count"] = int(m.group(1))

    # 보유수량
    m = re.search(r'보유수량:\s*(\d+)주', text)
    if m:
        data["current_qty"] = int(m.group(1))

    # 평단가
    m = re.search(r'평단가:\s*\$([0-9,.]+)', text)
    if m:
        data["avg_price"] = float(m.group(1).replace(",", ""))

    # 현재가
    m = re.search(r'현재가:\s*\$([0-9,.]+)', text)
    if m:
        data["current_price"] = float(m.group(1).replace(",", ""))

    # 수익률
    m = re.search(r'수익률:\s*([+-]?[0-9,.]+)%', text)
    if m:
        data["return_rate"] = float(m.group(1).replace(",", ""))

    return data


def parse_message(text: str, date: str | None = None) -> dict | None:
    """
    텔레그램 메시지를 자동 감지하여 파싱.
    date: YYYY-MM-DD 형식. 없으면 오늘 날짜 사용.
    """
    strategy = detect_strategy(text)
    if not strategy:
        return None

    if strategy == "vr":
        result = parse_vr_message(text)
    else:
        result = parse_infinite_message(text)

    if result:
        result["date"] = date or datetime.now().strftime("%Y-%m-%d")

    return result
