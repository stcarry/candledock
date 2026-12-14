# Added by CandleDock contributors. Parameter table shared by the three Laoer VR strategies.
"""라오어 VR 계열 3개 전략(raore_vr, raore_vr_v2, raore_vr_fix_buy)이 공유하는 파라미터 정의.

모듈 이름이 `_` 로 시작하므로 discover_special_strategies() 가 전략으로 취급하지 않는다.
언어는 호출 시점에 결정된다 (import 시점에 tr() 을 평가하지 않는다).
"""
from __future__ import annotations

from i18n import tr


def vr_params() -> list:
    """STRATEGY_PARAMS for the VR family, built in the language of the current request."""
    return [
        {
            "name": "initial_capital",
            "label": tr("초기 투자금 (예수금)", "Initial capital (cash)"),
            "type": "number",
            "default": 10000,
            "required": True,
            "hint": tr("초기 Pool 금액 (예수금)", "Initial pool amount (cash)"),
            "min": 1,
            "step": 1,
        },
        {
            "name": "vr_mode",
            "label": tr("운용 모드", "Operating mode"),
            "type": "select",
            "default": "accumulate",
            "required": True,
            "hint": tr(
                "모드 선택 시 아래 G값·풀 비율·사이클 금액이 자동으로 채워집니다 (직접 수정 가능)",
                "Selecting a mode auto-fills the G value, pool usage ratio and cycle amount below (you can still edit them)",
            ),
            "options": [
                {"value": "accumulate", "label": tr("적립식 — 매 사이클 추가 납입", "Recurring (DCA) — add funds every cycle")},
                {"value": "lump_sum",   "label": tr("거치식 — 추가 납입 없음", "Lump-sum — no additional deposits")},
                {"value": "withdraw",   "label": tr("인출식 — 매 사이클 인출", "Withdrawal — withdraw funds every cycle")},
            ],
            # 모드별 연동 기본값 (프론트 자동 채움용)
            "mode_defaults": {
                "accumulate": {"g": 10, "pool_usage_ratio": 75, "cycle_amount": 200},
                "lump_sum":   {"g": 10, "pool_usage_ratio": 50, "cycle_amount": 0},
                "withdraw":   {"g": 20, "pool_usage_ratio": 25, "cycle_amount": -100},
            },
        },
        {
            "name": "g",
            "label": tr("G값 (분할 계수)", "G value (division factor)"),
            "type": "number",
            "default": 10,
            "required": False,
            "hint": tr("V를 G등분하여 Pool 재조정 속도 결정", "Divides V by G to set how fast the pool is rebalanced"),
            "min": 1,
            "max": 100,
            "step": 1,
        },
        {
            "name": "pool_usage_ratio",
            "label": tr("풀 사용 비율 (%)", "Pool usage ratio (%)"),
            "type": "number",
            "default": 75,
            "required": False,
            "hint": tr("사이클당 매수에 쓸 Pool의 최대 비율", "Maximum share of the pool to spend on buys per cycle"),
            "min": 1,
            "max": 100,
            "step": 1,
        },
        {
            "name": "cycle_amount",
            "label": tr("사이클당 적립/인출 금액", "Deposit / withdrawal per cycle"),
            "type": "number",
            "default": 200,
            "required": False,
            "hint": tr(
                "사이클마다 Pool에 추가할 금액 (인출식은 자동으로 음수 처리됨)",
                "Amount added to the pool each cycle (treated as negative automatically in withdrawal mode)",
            ),
            "step": 1,
        },
        {
            "name": "band_ratio",
            "label": tr("밴드 비율 (%)", "Band ratio (%)"),
            "type": "number",
            "default": 15,
            "required": False,
            "hint": tr(
                "V 기준 ±N% 범위에서 매수/매도망 생성 (기본: 15%)",
                "Buy/sell grids are built within ±N% of V (default: 15%)",
            ),
            "min": 1,
            "max": 50,
            "step": 0.5,
        },
        {
            "name": "cycle_days",
            "label": tr("사이클 기간 (거래일)", "Cycle length (trading days)"),
            "type": "number",
            "default": 10,
            "required": False,
            "hint": tr("1 사이클 = N 거래일 (기본: 10거래일)", "1 cycle = N trading days (default: 10)"),
            "min": 1,
            "max": 100,
            "step": 1,
        },
    ]
