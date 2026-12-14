"""
matplotlib 차트 생성 유틸

백테스트 결과를 받아 PNG 이미지(base64)를 반환.
타이틀: "{전략명} — {티커} ({시작}~{종료})"
"""

from __future__ import annotations

import base64
import io
import logging

import matplotlib
matplotlib.use("Agg")   # 헤드리스 서버 환경 (GUI 없음)

import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import matplotlib.dates as mdates
import numpy as np
import pandas as pd
import platform
from i18n import tr

# ── Toss 다크 모드 디자인 컬러 팔레트 ──────────────────
PALETTE = [
    "#3182f6",  # Brand Blue
    "#2ecc71",  # Green
    "#ff4d4f",  # Red
    "#a234c7",  # Purple
    "#ff9c6e",  # Orange
    "#18a5a5",  # Teal
]
BENCHMARK_COLOR = "#4e5968"   # grey600
INVEST_COLOR    = "#333d4b"   # grey700 (투입 원금선)

BG_COLOR        = "#191f28"   # Toss Dark BG
GRID_COLOR      = "#2d3541"   # Subtle Grid
TEXT_COLOR      = "#f9fafb"   # White/Grey50
CAPTION_COLOR   = "#8b95a1"   # Grey400

# ── 한글 폰트 및 다크모드 전역 설정 ──────────────────
if platform.system() == "Darwin":  # macOS
    plt.rcParams["font.family"] = "Apple SD Gothic Neo"
elif platform.system() == "Windows":
    plt.rcParams["font.family"] = "Malgun Gothic"
else:
    plt.rcParams["font.family"] = "NanumGothic"

plt.rcParams["axes.unicode_minus"] = False
plt.rcParams["figure.facecolor"] = BG_COLOR
plt.rcParams["axes.facecolor"] = BG_COLOR
plt.rcParams["axes.edgecolor"] = GRID_COLOR
plt.rcParams["axes.labelcolor"] = TEXT_COLOR
plt.rcParams["xtick.color"] = CAPTION_COLOR
plt.rcParams["ytick.color"] = CAPTION_COLOR
plt.rcParams["text.color"] = TEXT_COLOR
plt.rcParams["legend.facecolor"] = BG_COLOR
plt.rcParams["legend.edgecolor"] = GRID_COLOR
plt.rcParams["grid.color"] = GRID_COLOR

logger = logging.getLogger(__name__)


def build_chart(
    results:       list[dict],
    strategy_name: str,
    currency:      str = "USD",
    benchmark:     dict | None = None,
    figsize:       tuple = (12, 6),
) -> str:
    """
    백테스트 결과를 matplotlib으로 그려 base64 PNG 문자열 반환.

    Args:
        results       : [ {ticker, name, equity_series, metrics}, ... ]
        strategy_name : 차트 타이틀에 사용할 전략명
        currency      : "KRW" | "USD"
        benchmark     : 벤치마크 결과 dict (없으면 None)
        figsize       : 그림 크기 (인치)

    Returns:
        base64 인코딩된 PNG 문자열 (data URI 없이 순수 base64)
    """
    fig, ax = plt.subplots(figsize=figsize, facecolor=BG_COLOR)
    ax.set_facecolor(BG_COLOR)

    # ── 그리드 ──────────────────────────────
    ax.grid(axis="y", color=GRID_COLOR, linewidth=1.0, zorder=0)
    ax.grid(axis="x", color=GRID_COLOR, linewidth=0.5, zorder=0)
    ax.set_axisbelow(True)

    # ── 투입 원금 기준선 (첫 번째 결과 기준) ──
    if results:
        first = results[0]
        invested = first["metrics"].get("total_invest", 0)
        if invested > 0:
            ax.axhline(
                y=invested, color=INVEST_COLOR, linewidth=1.2,
                linestyle="--", zorder=1, label=tr("투입 원금", "Invested principal")
            )

    # ── 각 티커 라인 ──────────────────────────
    all_series = []
    for i, res in enumerate(results):
        eq   = res["equity_series"]
        name = res.get("name", res["ticker"])

        # 종합 포트폴리오 강조 설정
        is_portfolio = res["ticker"] == "Portfolio"
        color = "#ffffff" if is_portfolio else PALETTE[i % len(PALETTE)]
        lw    = 3.5 if is_portfolio else 2.2
        z     = 10 if is_portfolio else 3
        label = name if is_portfolio else f"{name} ({res['ticker']})"

        ax.plot(eq.index, eq.values, color=color, linewidth=lw,
                label=label, zorder=z)

        # 시작/종료 마커
        ax.scatter(eq.index[0],  eq.values[0],  color=color, s=60, zorder=z+1)
        ax.scatter(eq.index[-1], eq.values[-1], color=color, s=80, zorder=z+1,
                   marker="*")
        all_series.append(eq)

    # ── 벤치마크 라인 ──────────────────────────
    if benchmark:
        beq  = benchmark["equity_series"]
        bname = benchmark.get("name", benchmark["ticker"])
        ax.plot(beq.index, beq.values,
                color=BENCHMARK_COLOR, linewidth=1.5,
                linestyle=":", label=tr(f"벤치마크: {bname}", f"Benchmark: {bname}"), zorder=2)
        all_series.append(beq)

    # ── 축 포맷 ──────────────────────────────
    if currency == "KRW":
        ax.yaxis.set_major_formatter(
            mticker.FuncFormatter(lambda x, _: tr(f"{int(x):,}원", f"\u20a9{int(x):,}"))
        )
    else:
        ax.yaxis.set_major_formatter(
            mticker.FuncFormatter(lambda x, _: f"${x:,.0f}")
        )

    ax.xaxis.set_major_formatter(mdates.DateFormatter("%Y-%m"))
    ax.xaxis.set_major_locator(mdates.AutoDateLocator())
    plt.xticks(rotation=30, ha="right", fontsize=9, color=CAPTION_COLOR)
    plt.yticks(fontsize=9, color=CAPTION_COLOR)

    # ── 타이틀 ──────────────────────────────
    tickers_str = " · ".join(res["ticker"] for res in results)
    if all_series:
        start_str = all_series[0].index[0].strftime("%Y.%m.%d")
        end_str   = all_series[0].index[-1].strftime("%Y.%m.%d")
        period_str = f"{start_str} ~ {end_str}"
    else:
        period_str = ""

    ax.set_title(
        f"{strategy_name}  —  {tickers_str}\n{period_str}",
        fontsize=13, color=TEXT_COLOR,
        pad=14, loc="left",
    )

    # ── 범례 ──────────────────────────────
    legend = ax.legend(
        fontsize=10, frameon=True, loc="upper left",
        framealpha=0.92, edgecolor=GRID_COLOR,
    )
    legend.get_frame().set_facecolor(BG_COLOR)

    # ── 스파인 정리 ──────────────────────────
    for spine in ["top", "right"]:
        ax.spines[spine].set_visible(False)
    for spine in ["left", "bottom"]:
        ax.spines[spine].set_color(GRID_COLOR)

    ax.set_xlabel("")
    ax.set_ylabel("")

    plt.tight_layout()

    # ── PNG → base64 ──────────────────────────
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                facecolor=BG_COLOR)
    plt.close(fig)
    buf.seek(0)
    return base64.b64encode(buf.read()).decode("utf-8")


def build_table_rows(
    results: list[dict],
    currency: str = "USD",
) -> tuple[list[str], list[list]]:
    """
    백테스트 결과를 CSV/HTML 테이블용 행/열로 변환.

    Returns:
        (headers, rows)
    """
    from utils.metrics import fmt_currency, fmt_percent

    headers = [
        tr("티커", "Ticker"), tr("종목명", "Name"), tr("테스트 기간", "Test period"),
        tr("투입 원금", "Invested principal"), tr("최종 자산", "Final value"),
        tr("총 수익률", "Total return"), "CAGR", "MDD",
    ]
    rows = []
    for res in results:
        m = res.get("metrics", {})
        cur = res.get("currency", currency)
        rows.append([
            res["ticker"],
            res.get("name", ""),
            m.get("period", ""),
            fmt_currency(m.get("total_invest", 0), cur),
            fmt_currency(m.get("final_value", 0), cur),
            fmt_percent(m.get("total_return", 0)),
            fmt_percent(m.get("cagr", 0)),
            fmt_percent(m.get("mdd", 0), sign=False),
        ])
    return headers, rows
