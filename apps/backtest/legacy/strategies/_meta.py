# Added by CandleDock contributors. Shared language-aware helpers for the strategy modules.
"""Language-aware helpers shared by the strategy modules (ko / en).

Nothing here evaluates `tr()` at import time: every helper builds its string when called,
so the language of the request being served (see `i18n.set_lang`) is honoured.
"""
from __future__ import annotations

from i18n import tr

# 전략 모듈이 노출하는 메타데이터 속성 -> 이를 만드는 모듈 함수 이름
_LAZY_ATTRS = {
    "STRATEGY_TITLE": "strategy_title",
    "STRATEGY_DESCRIPTION": "strategy_description",
    "STRATEGY_PARAMS": "strategy_params",
}


def lazy_strategy_attrs(module_globals: dict):
    """Return a PEP 562 module ``__getattr__`` serving STRATEGY_TITLE / STRATEGY_DESCRIPTION /
    STRATEGY_PARAMS by calling ``strategy_title()`` / ``strategy_description()`` /
    ``strategy_params()`` of the module on every access.

    Usage in a strategy module::

        __getattr__ = lazy_strategy_attrs(globals())

    The three constants must NOT also be defined as plain module attributes, otherwise the
    plain value would win and the language could not be resolved per request.
    """
    def __getattr__(name: str):
        func_name = _LAZY_ATTRS.get(name)
        if func_name is not None and func_name in module_globals:
            return module_globals[func_name]()
        raise AttributeError(f"module {module_globals.get('__name__')!r} has no attribute {name!r}")

    return __getattr__


# ── 공통 사용자 메시지 ─────────────────────────────────────

def no_data_error(ticker: str) -> str:
    return tr(f"데이터 없음: {ticker}", f"No data: {ticker}")


def start_adjusted_notice(ticker: str, requested_start: str, actual_start: str) -> str:
    """단일 종목: 요청 시작일에 데이터가 없어 시작일을 자동 조정했다는 안내."""
    return tr(
        f"종목({ticker})이 요청하신 시작일({requested_start})에 존재하지 않아, "
        f"백테스트 시작일을 {actual_start}로 자동 조정했습니다.",
        f"{ticker} did not exist on the requested start date ({requested_start}), "
        f"so the backtest start date was automatically adjusted to {actual_start}.",
    )


def start_adjusted_notice_multi(tickers: list, requested_start: str, actual_start: str) -> str:
    """복수 종목: 가장 늦게 상장한 종목 때문에 전체 시작일을 조정했다는 안내."""
    joined = ", ".join(tickers)
    return tr(
        f"일부 종목({joined})이 요청하신 시작일({requested_start})에 존재하지 않아, "
        f"모든 종목의 백테스트 시작일을 {actual_start}로 자동 조정했습니다.",
        f"Some tickers ({joined}) did not exist on the requested start date ({requested_start}), "
        f"so the backtest start date for all tickers was automatically adjusted to {actual_start}.",
    )
