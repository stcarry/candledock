import json
import math
import os
import sys
import logging

# 프로젝트 루트를 Python 경로에 추가 (uvicorn reload 환경 대응)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from fastapi import FastAPI, Request
from fastapi.templating import Jinja2Templates
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, RedirectResponse
from dotenv import load_dotenv
from strategies.special import discover_special_strategies, load_special_strategy_module
from i18n import tr, get_lang

# Desktop: credentials are never loaded from a nearby .env file.
APP_ENV = os.getenv("APP_ENV", "development")
APP_NAME = os.getenv("APP_NAME", "Stock Backtest")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
logger.info("Starting %s (%s)", APP_NAME, APP_ENV)


# ── NaN-safe JSON 인코더 ─────────────────────────────────────────────
# float NaN / Inf 값을 JSON null 로 변환합니다.
# FastAPI 기본 JSONResponse 를 교체하면 모든 엔드포인트에 자동 적용됩니다.
from fastapi.responses import JSONResponse as _BaseJSONResponse

class NaNSafeJSONResponse(_BaseJSONResponse):
    """NaN / Inf → None 으로 변환하여 JSON 직렬화 오류를 방지합니다."""
    @staticmethod
    def _clean(obj):
        if isinstance(obj, float) and not math.isfinite(obj):
            return None
        if isinstance(obj, dict):
            return {k: NaNSafeJSONResponse._clean(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [NaNSafeJSONResponse._clean(v) for v in obj]
        return obj

    def render(self, content) -> bytes:
        return json.dumps(
            self._clean(content),
            ensure_ascii=False,
            allow_nan=False,
        ).encode("utf-8")

app = FastAPI(title=APP_NAME, default_response_class=NaNSafeJSONResponse)

app.mount(
    "/static",
    StaticFiles(directory=os.path.join(BASE_DIR, "static")),
    name="static",
)
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))
# Language helpers for templates: {{ tr('한글', 'English') }} / {{ get_lang() }} (evaluated per request).
templates.env.globals["tr"] = tr
templates.env.globals["get_lang"] = get_lang


def nav_context() -> dict:
    return {"special_strategies": discover_special_strategies()}


# ─────────────────────────────────────────────
# 라우트
# ─────────────────────────────────────────────
@app.get("/", response_class=HTMLResponse)
async def home():
    return RedirectResponse(url="/general")


@app.get("/general", response_class=HTMLResponse)
async def general(request: Request, type: str = "buyhold"):
    ctx = nav_context()
    ctx["current_page"] = "general"
    ctx["active_strategy"] = type
    return templates.TemplateResponse(request, "general.html", ctx)


@app.get("/special/{strategy_id}", response_class=HTMLResponse)
async def special(request: Request, strategy_id: str):
    strategies = discover_special_strategies()
    strategy = next((s for s in strategies if s["id"] == strategy_id), None)
    if not strategy:
        return RedirectResponse(url="/general")
    ctx = nav_context()
    ctx["current_page"] = f"special_{strategy_id}"
    ctx["strategy"] = strategy
    return templates.TemplateResponse(request, "special.html", ctx)


@app.get("/compare", response_class=HTMLResponse)
async def compare(request: Request):
    ctx = nav_context()
    ctx["current_page"] = "compare"
    return templates.TemplateResponse(request, "compare.html", ctx)


@app.get("/portfolios", response_class=HTMLResponse)
async def portfolios(request: Request):
    ctx = nav_context()
    ctx["current_page"] = "portfolios"
    return templates.TemplateResponse(request, "portfolios.html", ctx)


# ─────────────────────────────────────────────
# 실시간 대시보드
# ─────────────────────────────────────────────
DASHBOARD_FILE = os.path.join(BASE_DIR, "data", "dashboard_history.json")


def _load_dashboard():
    import json
    if not os.path.exists(DASHBOARD_FILE):
        return {"vr": {}, "infinite": {}}
    try:
        with open(DASHBOARD_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"vr": {}, "infinite": {}}


def _save_dashboard(data):
    import json
    os.makedirs(os.path.dirname(DASHBOARD_FILE), exist_ok=True)
    with open(DASHBOARD_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


@app.get("/dashboard", response_class=HTMLResponse)
async def dashboard(request: Request):
    ctx = nav_context()
    ctx["current_page"] = "dashboard"
    return templates.TemplateResponse(request, "dashboard.html", ctx)


@app.get("/api/dashboard/data")
async def api_dashboard_data():
    return _load_dashboard()


@app.post("/api/dashboard/parse")
async def api_dashboard_parse(request: Request):
    """텔레그램 메시지를 파싱하여 결과 반환 (저장하지 않음)"""
    from utils.telegram_parser import parse_message
    try:
        body = await request.json()
        text = body.get("text", "")
        date = body.get("date", "")
        result = parse_message(text, date or None)
        if not result:
            return {"error": tr(
                "인식할 수 없는 메시지 형식입니다. [Laore_VR] 또는 [TICKER 현재 상태] 형식의 메시지를 붙여넣어 주세요.",
                "Unrecognized message format. Paste a message in the [Laore_VR] or [TICKER 현재 상태] format.",
            )}
        return {"ok": True, "parsed": result}
    except Exception as e:
        return {"error": str(e)}


@app.post("/api/dashboard/add")
async def api_dashboard_add(request: Request):
    """파싱된 데이터를 히스토리에 추가"""
    try:
        body = await request.json()
        record = body.get("record", {})
        strategy = record.get("strategy", "")
        ticker = record.get("ticker", "")

        if not strategy or not ticker:
            return {"error": tr("전략과 티커 정보가 필요합니다", "Strategy and ticker information is required")}

        data = _load_dashboard()
        if strategy not in data:
            data[strategy] = {}
        if ticker not in data[strategy]:
            data[strategy][ticker] = []

        # 같은 날짜 중복 방지 (덮어쓰기)
        date = record.get("date", "")
        data[strategy][ticker] = [
            r for r in data[strategy][ticker] if r.get("date") != date
        ]

        # strategy 키 제거 후 저장
        save_record = {k: v for k, v in record.items() if k != "strategy"}
        data[strategy][ticker].append(save_record)
        data[strategy][ticker].sort(key=lambda x: x.get("date", ""))

        _save_dashboard(data)
        return {"ok": True}
    except Exception as e:
        return {"error": str(e)}


@app.delete("/api/dashboard/delete")
async def api_dashboard_delete(request: Request):
    """특정 날짜의 데이터 삭제"""
    try:
        body = await request.json()
        strategy = body.get("strategy", "")
        ticker = body.get("ticker", "")
        date = body.get("date", "")

        data = _load_dashboard()
        if strategy in data and ticker in data[strategy]:
            data[strategy][ticker] = [
                r for r in data[strategy][ticker] if r.get("date") != date
            ]
            _save_dashboard(data)
        return {"ok": True}
    except Exception as e:
        return {"error": str(e)}


@app.get("/api/dashboard/export")
async def api_dashboard_export():
    from fastapi.responses import JSONResponse
    data = _load_dashboard()
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": "attachment; filename=dashboard_history.json"}
    )


# ─────────────────────────────────────────────
# API 엔드포인트 (Phase 4+ 에서 구현)
# ─────────────────────────────────────────────
# 티커 정보 조회 (프론트 실시간 검증용)
# ─────────────────────────────────────────────
@app.get("/api/ticker/info")
async def api_ticker_info(ticker: str):
    """
    ?ticker=AAPL 또는 ?ticker=005930
    종목명, 통화, 현재가, 국적 반환
    """
    from data.fetcher import fetch_info
    try:
        return fetch_info(ticker)
    except Exception as e:
        return {"ticker": ticker, "valid": False, "error": str(e)}


# ─────────────────────────────────────────────
# 포트폴리오 저장/관리 API
# ─────────────────────────────────────────────
PORTFOLIO_FILE = os.path.join(BASE_DIR, "data", "portfolios.json")

def _load_portfolios():
    import json
    if not os.path.exists(PORTFOLIO_FILE):
        return []
    try:
        with open(PORTFOLIO_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return []

def _save_portfolios(portfolios):
    import json
    with open(PORTFOLIO_FILE, "w", encoding="utf-8") as f:
        json.dump(portfolios, f, ensure_ascii=False, indent=2)

@app.get("/api/portfolios")
async def api_get_portfolios():
    return _load_portfolios()

@app.post("/api/portfolios")
async def api_save_portfolio(request: Request):
    import time
    try:
        body = await request.json()
        name = body.get("name", "").strip()
        if not name:
            return {"error": tr("포트폴리오 이름을 입력해주세요", "Please enter a portfolio name")}

        # 데이터 디렉토리 존재 확인
        os.makedirs(os.path.dirname(PORTFOLIO_FILE), exist_ok=True)

        portfolios = _load_portfolios()
        new_pf = {
            "id": str(int(time.time())),
            "name": name,
            "payload": body.get("payload"),
            "created_at": time.strftime("%Y-%m-%d %H:%M:%S")
        }
        portfolios.insert(0, new_pf)
        _save_portfolios(portfolios)
        logger.info(f"Portfolio saved: {name} (ID: {new_pf['id']})")
        return {"ok": True, "id": new_pf["id"]}
    except Exception as e:
        logger.exception("포트폴리오 저장 중 서버 오류")
        return {"error": tr(f"서버 오류: {str(e)}", f"Server error: {str(e)}")}

@app.delete("/api/portfolios/{pf_id}")
async def api_delete_portfolio(pf_id: str):
    portfolios = _load_portfolios()
    portfolios = [p for p in portfolios if p["id"] != pf_id]
    _save_portfolios(portfolios)
    return {"ok": True}


# ─────────────────────────────────────────────
# 백테스트 API
# ─────────────────────────────────────────────
@app.post("/api/backtest/general")
async def api_backtest_general(request: Request):
    """
    일반 전략 백테스트 실행.
    Body (JSON):
        strategy_type     : "buyhold" | "accumulate"
        tickers           : ["AAPL"] 또는 ["AAPL", "005930"]
        start_date        : "YYYY-MM-DD"
        end_date          : "YYYY-MM-DD"
        initial_amount    : 10000000
        periodic_amount   : (적립식 전용) 1000000
        seed_amount       : (적립식 전용) 0
        frequency         : (적립식 전용) "1W"
        fee_rate          : null | 0.1
        price_basis       : "open" | "close" | "prev_close"
        reinvest_dividend : false
        use_benchmark     : false
        benchmark_ticker  : "^GSPC"
        currency          : "auto" | "KRW" | "USD"
    """
    from strategies.general import run_buy_hold, run_accumulate
    from utils.chart import build_chart, build_table_rows

    try:
        body = await request.json()
    except Exception:
        return {"error": tr("JSON 파싱 실패", "Failed to parse JSON")}

    # ── 파라미터 파싱 ──────────────────────────
    strategy_type = body.get("strategy_type", "buyhold")
    tickers       = body.get("tickers", [])
    if isinstance(tickers, str):
        tickers = [tickers]
    tickers = [t for t in tickers if t.strip()]

    if not tickers:
        return {"error": tr("티커를 입력해주세요", "Please enter a ticker")}

    start_date = body.get("start_date", "")
    end_date   = body.get("end_date", "")
    if not start_date or not end_date:
        return {"error": tr("날짜를 입력해주세요", "Please enter dates")}

    fee_raw    = body.get("fee_rate")
    fee_rate   = float(fee_raw) if fee_raw not in (None, "", "null") else None
    price_basis       = body.get("price_basis", "open")
    reinvest_dividend = bool(body.get("reinvest_dividend", False))
    currency          = body.get("currency", "auto")

    benchmark_ticker = None
    if body.get("use_benchmark"):
        bt = body.get("benchmark_ticker", "")
        if bt and bt != "custom":
            benchmark_ticker = bt
        elif bt == "custom":
            benchmark_ticker = body.get("benchmark_custom", "").strip() or None

    # ── 티커별 금액 파싱 (거치식) ──────────────────
    raw_amounts = body.get("amounts", [])
    if isinstance(raw_amounts, (int, float)):
        raw_amounts = [raw_amounts]
    amounts = [float(a) for a in raw_amounts] if raw_amounts else []
    # 길이 맞추기: 부족하면 0으로 채움
    while len(amounts) < len(tickers):
        amounts.append(0.0)
    amounts = amounts[:len(tickers)]

    strategy_name = (
        tr("거치식 (Buy & Hold)", "Lump-sum (Buy & Hold)")
        if strategy_type == "buyhold"
        else tr("적립식 (Accumulate)", "Recurring / DCA (Accumulate)")
    )

    try:
        # ── 백테스트 실행 ──────────────────────────
        if strategy_type == "buyhold":
            run_result = run_buy_hold(
                tickers=tickers,
                start=start_date,
                end=end_date,
                amounts=amounts,
                fee_rate=fee_rate,
                price_basis=price_basis,
                reinvest_dividend=reinvest_dividend,
                benchmark_ticker=benchmark_ticker,
                currency=currency,
            )
        else:
            run_result = run_accumulate(
                tickers=tickers,
                start=start_date,
                end=end_date,
                periodic_amounts=amounts,          # 티커별 적립금액
                frequency=body.get("frequency", "1W"),
                seed_amount=float(body.get("seed_amount", 0) or 0),
                fee_rate=fee_rate,
                price_basis=price_basis,
                reinvest_dividend=reinvest_dividend,
                benchmark_ticker=benchmark_ticker,
                currency=currency,
            )

        results   = run_result["results"]
        benchmark = run_result.get("benchmark")

        # 통화 결정 (복수 티커면 첫 번째 기준)
        out_currency = results[0]["currency"] if results else "USD"

        # ── 차트 생성 ──────────────────────────────
        chart_b64 = build_chart(
            results=results,
            strategy_name=strategy_name,
            currency=out_currency,
            benchmark=benchmark,
        )

        # ── 테이블 ────────────────────────────────
        table_headers, table_rows = build_table_rows(results, out_currency)

        # ── 첫 번째 티커 지표 (단일 티커용 요약 카드) ──
        primary_metrics = results[0]["metrics"] if results else {}

        return {
            "ok":             True,
            "chart_b64":      chart_b64,
            "metrics":        primary_metrics,
            "all_metrics":    [r["metrics"] for r in results],
            "table_headers":  table_headers,
            "table_rows":     table_rows,
            "results":        [
                {
                    "ticker":     r["ticker"],
                    "name":       r.get("name", ""),
                    "daily_data": r.get("daily_data", []),
                    "trades":     r.get("trades", []),
                }
                for r in results
            ],
            "daily_data":     results[0].get("daily_data", []) if results else [],
            "title":          f"{strategy_name} — {', '.join(t for t in tickers)}",
            "period":         primary_metrics.get("period", ""),
            "currency":       out_currency,
            "notices":        run_result.get("notices", []),
        }

    except Exception as e:
        logger.exception("백테스트 실행 오류")
        return {"error": str(e)}


@app.post("/api/backtest/special/{strategy_id}")
async def api_backtest_special(strategy_id: str, request: Request):
    """
    스페셜 전략 백테스트 실행.
    strategies/special/{strategy_id}.py 의 run(params) 함수를 호출.
    """
    from utils.chart import build_chart, build_table_rows

    try:
        body = await request.json()
    except Exception:
        return {"error": tr("JSON 파싱 실패", "Failed to parse JSON")}

    # 필수 파라미터 검증
    ticker = body.get("ticker", "")
    if isinstance(ticker, str):
        ticker = ticker.strip()

    if not ticker and not body.get("tickers_data"):
        return {"error": tr("티커를 입력해주세요", "Please enter a ticker")}

    if not body.get("start_date") or not body.get("end_date"):
        return {"error": tr("날짜를 입력해주세요", "Please enter dates")}

    # 전략 모듈 동적 로드
    try:
        module = load_special_strategy_module(strategy_id)
    except ModuleNotFoundError:
        return {"error": tr(f"전략을 찾을 수 없습니다: {strategy_id}", f"Strategy not found: {strategy_id}")}

    strategy_title = getattr(module, "STRATEGY_TITLE", strategy_id)

    try:
        run_result = module.run(body)
        results   = run_result["results"]
        benchmark = run_result.get("benchmark")

        out_currency = results[0]["currency"] if results else "USD"

        chart_b64 = build_chart(
            results=results,
            strategy_name=strategy_title,
            currency=out_currency,
            benchmark=benchmark,
        )
        table_headers, table_rows = build_table_rows(results, out_currency)
        primary_metrics = results[0]["metrics"] if results else {}

        return {
            "ok":            True,
            "chart_b64":     chart_b64,
            "metrics":       primary_metrics,
            "all_metrics":   [r["metrics"] for r in results],
            "table_headers": table_headers,
            "table_rows":    table_rows,
            "results":       [
                {
                    "ticker":     r["ticker"],
                    "name":       r.get("name", ""),
                    "daily_data": r.get("daily_data", []),
                    "trades":     r.get("trades", []),
                }
                for r in results
            ],
            "daily_data":    results[0].get("daily_data", []) if results else [],
            "title":         f"{strategy_title} — {ticker}",
            "period":        primary_metrics.get("period", ""),
            "currency":      out_currency,
            "notices":       run_result.get("notices", []),
        }

    except Exception as e:
        logger.exception(f"스페셜 전략 실행 오류 ({strategy_id})")
        return {"error": str(e)}


def _representative_compare_result(run_result: dict, label: str) -> dict:
    results = run_result.get("results", [])
    if not results:
        raise ValueError(tr("결과가 없습니다", "No results"))

    result = next((r for r in results if r.get("ticker") == "Portfolio"), results[0]).copy()
    result["metrics"] = result.get("metrics", {}).copy()
    result["name"] = label
    result["ticker"] = result.get("ticker", "")
    result["daily_data"] = result.get("daily_data", [])
    return result


def _format_compare_tickers(tickers: list[str]) -> str:
    clean = [t.strip().upper() for t in tickers if t.strip()]
    if len(clean) > 1:
        return tr("포트폴리오(", "Portfolio(") + ", ".join(clean) + ")"
    return clean[0] if clean else ""


@app.post("/api/backtest/compare")
async def api_backtest_compare(request: Request):
    from strategies.general import run_buy_hold, run_accumulate
    from utils.chart import build_chart, build_table_rows

    try:
        body = await request.json()
    except Exception:
        return {"error": tr("JSON 파싱 실패", "Failed to parse JSON")}

    start_date = body.get("start_date", "")
    end_date = body.get("end_date", "")
    items = body.get("items", [])

    if not start_date or not end_date:
        return {"error": tr("날짜를 입력해주세요", "Please enter dates")}
    if not isinstance(items, list) or len(items) < 2:
        return {"error": tr("비교 대상은 2개 이상 추가해주세요", "Add at least 2 items to compare")}

    combined_results = []
    notices = []

    for idx, item in enumerate(items, start=1):
        strategy_type = item.get("strategy_type", "")
        tickers = item.get("tickers", [])
        amounts = item.get("amounts", [])
        if isinstance(tickers, str):
            tickers = [tickers]
        tickers = [t.strip().upper() for t in tickers if t and t.strip()]

        if not tickers:
            return {"error": tr(f"{idx}번째 비교 대상의 티커를 입력해주세요", f"Please enter a ticker for comparison item #{idx}")}

        try:
            if strategy_type == "buyhold":
                amounts = [float(a or 0) for a in amounts]
                if len(amounts) < len(tickers):
                    amounts.extend([0.0] * (len(tickers) - len(amounts)))
                if all(a <= 0 for a in amounts):
                    return {"error": tr(f"{idx}번째 거치식 전략의 매입금액을 입력해주세요", f"Please enter the purchase amount for lump-sum item #{idx}")}

                run_result = run_buy_hold(
                    tickers=tickers,
                    start=start_date,
                    end=end_date,
                    amounts=amounts,
                    fee_rate=item.get("fee_rate"),
                    price_basis=item.get("price_basis", "open"),
                    reinvest_dividend=bool(item.get("reinvest_dividend", False)),
                    benchmark_ticker=None,
                    currency=item.get("currency", "auto"),
                )
                label = f"{tr('거치식', 'Lump-sum')} — {_format_compare_tickers(tickers)}"

            elif strategy_type == "accumulate":
                amounts = [float(a or 0) for a in amounts]
                if len(amounts) < len(tickers):
                    amounts.extend([0.0] * (len(tickers) - len(amounts)))
                if all(a <= 0 for a in amounts):
                    return {"error": tr(f"{idx}번째 적립식 전략의 1회차 적립금액을 입력해주세요", f"Please enter the first-installment amount for recurring item #{idx}")}

                run_result = run_accumulate(
                    tickers=tickers,
                    start=start_date,
                    end=end_date,
                    periodic_amounts=amounts,
                    frequency=item.get("frequency", "1W"),
                    seed_amount=float(item.get("seed_amount", 0) or 0),
                    fee_rate=item.get("fee_rate"),
                    price_basis=item.get("price_basis", "open"),
                    reinvest_dividend=bool(item.get("reinvest_dividend", False)),
                    benchmark_ticker=None,
                    currency=item.get("currency", "auto"),
                )
                label = f"{tr('적립식', 'Recurring')} — {_format_compare_tickers(tickers)}"

            elif strategy_type.startswith("special_"):
                strategy_id = strategy_type.removeprefix("special_")
                module = load_special_strategy_module(strategy_id)
                strategy_title = getattr(module, "STRATEGY_TITLE", strategy_id)
                params = item.get("params", {}) if isinstance(item.get("params", {}), dict) else {}

                special_results = []
                special_notices = []
                total_invested = 0.0
                for ticker in tickers:
                    run_params = {**params, "ticker": ticker, "start_date": start_date, "end_date": end_date}
                    result = module.run(run_params)
                    special_notices.extend(result.get("notices", []))
                    first = result.get("results", [])[0]
                    special_results.append(first)
                    total_invested += first.get("metrics", {}).get("total_invest", 0)

                if len(special_results) > 1:
                    import pandas as pd
                    portfolio_equity = pd.Series(0.0, index=special_results[0]["equity_series"].index)
                    for res in special_results:
                        portfolio_equity = portfolio_equity.add(res["equity_series"], fill_value=0)
                    from utils.metrics import summarize
                    currency = special_results[0].get("currency", "USD")
                    portfolio_daily = []
                    for dt_idx in portfolio_equity.index:
                        dt_str = dt_idx.strftime("%Y-%m-%d")
                        portfolio_daily.append({
                            "date": dt_str,
                            "total_equity": round(float(portfolio_equity.loc[dt_idx]), 2),
                            "invested": round(total_invested, 2),
                        })
                    run_result = {
                        "results": [{
                            "ticker": "Portfolio",
                            "name": tr("종합 포트폴리오", "Overall Portfolio"),
                            "equity_series": portfolio_equity,
                            "metrics": summarize(portfolio_equity, total_invested, currency),
                            "daily_data": portfolio_daily,
                            "currency": currency,
                        }],
                        "benchmark": None,
                        "notices": special_notices,
                    }
                else:
                    run_result = {"results": special_results, "benchmark": None, "notices": special_notices}
                label = f"{strategy_title} — {_format_compare_tickers(tickers)}"

            else:
                return {"error": tr(f"{idx}번째 비교 대상의 전략을 선택해주세요", f"Please select a strategy for comparison item #{idx}")}

            notices.extend(run_result.get("notices", []))
            combined_results.append(_representative_compare_result(run_result, label))
        except ModuleNotFoundError:
            return {"error": tr(f"{idx}번째 스페셜 전략을 찾을 수 없습니다", f"Special strategy for comparison item #{idx} not found")}
        except Exception as e:
            logger.exception("전략 비교 실행 오류")
            return {"error": tr(f"{idx}번째 비교 대상 실행 실패: {str(e)}", f"Comparison item #{idx} failed to run: {str(e)}")}

    currencies = {r.get("currency", "USD") for r in combined_results}
    if len(currencies) > 1:
        return {"error": tr(
            "서로 다른 통화 결과는 한 그래프에서 비교할 수 없습니다. 통화 표시를 동일하게 맞춰주세요.",
            "Results in different currencies cannot be compared on one chart. Set the currency display to the same currency.",
        )}

    out_currency = combined_results[0].get("currency", "USD")
    compare_title = tr("전략 비교", "Strategy Comparison")
    chart_b64 = build_chart(combined_results, compare_title, out_currency)
    table_headers, table_rows = build_table_rows(combined_results, out_currency)

    # 날짜별 각 전략의 자산 가치를 정렬한 일별 비교 데이터 구성
    all_dates = sorted(list(set().union(*[res["equity_series"].index for res in combined_results])))
    compare_daily = []
    for dt_val in all_dates:
        dt_str = dt_val.strftime("%Y-%m-%d")
        row_dict = {"date": dt_str}
        for res in combined_results:
            eq_val = res["equity_series"].get(dt_val, None)
            if eq_val is not None:
                row_dict[res["name"]] = round(float(eq_val), 2)
            else:
                row_dict[res["name"]] = None
        compare_daily.append(row_dict)

    return {
        "ok": True,
        "chart_b64": chart_b64,
        "table_headers": table_headers,
        "table_rows": table_rows,
        "results": [
            {
                "ticker": r["ticker"],
                "name": r.get("name", ""),
                "daily_data": r.get("daily_data", []),
            }
            for r in combined_results
        ],
        "daily_data": compare_daily,
        "title": compare_title,
        "currency": out_currency,
        "notices": notices,
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        # venv 제외: 소스 파일만 감시
        reload_dirs=[
            os.path.join(BASE_DIR, "templates"),
            os.path.join(BASE_DIR, "static"),
            os.path.join(BASE_DIR, "strategies"),
            os.path.join(BASE_DIR, "data"),
            os.path.join(BASE_DIR, "utils"),
        ],
        reload_includes=["*.py", "*.html", "*.css", "*.js"],
    )
