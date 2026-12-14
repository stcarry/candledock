from __future__ import annotations

import logging
import pandas as pd
import numpy as np
from data.fetcher import fetch
from utils.metrics import summarize, compute_running_metrics
from i18n import tr
from .._meta import lazy_strategy_attrs

logger = logging.getLogger(__name__)

def strategy_title() -> str:
    return tr("V2 이평선 + 모멘텀", "V2 Moving Averages + Momentum")


def strategy_description() -> str:
    return tr(
        "단기/장기 이동평균선 교차와 200일 평균 모멘텀을 결합한 자산 배분 전략입니다. "
        "종목별 투자 비중(%)을 설정하여 매월 초에 다이내믹하게 리밸런싱합니다.",
        "An asset allocation strategy that combines short/long moving average crossovers with 200-day average momentum. "
        "Set a target weight (%) per ticker and the portfolio is rebalanced dynamically at the start of each month.",
    )


def strategy_params() -> list:
    return [
        {
            "name": "initial_capital",
            "label": tr("초기 투자 금액", "Initial investment"),
            "type": "number",
            "default": 10000000,
            "required": True,
            "hint": tr("초기 투자 금액 (예: 10000000)", "Initial investment amount (e.g. 10000000)"),
            "min": 1,
        },
        {
            "name": "short_ma",
            "label": tr("단기 이평선", "Short moving average"),
            "type": "number",
            "default": 5,
            "required": True,
            "hint": tr("단기 이동평균선 일수", "Number of days for the short moving average"),
            "min": 1,
        },
        {
            "name": "long_ma",
            "label": tr("장기 이평선", "Long moving average"),
            "type": "number",
            "default": 20,
            "required": True,
            "hint": tr("장기 이동평균선 일수", "Number of days for the long moving average"),
            "min": 1,
        },
        {
            "name": "tickers",
            "label": tr("종목 및 비중", "Tickers and weights"),
            "type": "ticker_weights",
            "required": True,
        }
    ]


# STRATEGY_TITLE / STRATEGY_DESCRIPTION / STRATEGY_PARAMS 는 호출 시점의 언어로 계산된다 (strategies/_meta.py 참고).
__getattr__ = lazy_strategy_attrs(globals())

def run(params: dict) -> dict:
    initial_capital = float(params.get("initial_capital", 10000000))
    short_ma = int(params.get("short_ma", 5))
    long_ma = int(params.get("long_ma", 20))
    start_date = params["start_date"]
    end_date = params["end_date"]

    tickers_data = params.get("tickers_data", [])
    if not tickers_data:
        ticker = params.get("ticker", "").strip().upper()
        if not ticker:
            raise ValueError(tr("종목이 설정되지 않았습니다.", "No ticker has been set."))
        tickers_data = [{"ticker": ticker, "weight": 100.0}]

    fix_rate = 0.1
    dynamic_rate = 0.6
    fee_rate = 0.0025

    total_weights = sum(float(item["weight"]) for item in tickers_data)
    if total_weights == 0:
        raise ValueError(tr("투자 비중의 합이 0일 수 없습니다.", "The sum of the investment weights cannot be 0."))

    stock_dfs = {}
    invest_list = []

    notices = []

    # 각 종목별 데이터 로드 및 전처리
    for item in tickers_data:
        ticker = item["ticker"].strip().upper()
        weight = float(item["weight"]) / total_weights

        try:
            df = fetch(ticker, start_date, end_date, "open")
        except Exception as e:
            logger.warning(tr(f"{ticker} 데이터 조회 실패: {e}", f"Failed to fetch data for {ticker}: {e}"))
            continue

        if df.empty:
            continue

        # 전일 종가
        df['prevClose'] = df['Close'].shift(1)

        # 이동평균선 계산
        df[f'{short_ma}ma_before'] = df['Close'].rolling(short_ma).mean().shift(1)
        df[f'{short_ma}ma_before2'] = df['Close'].rolling(short_ma).mean().shift(2)
        df[f'{long_ma}ma_before'] = df['Close'].rolling(long_ma).mean().shift(1)

        # 200일 평균 모멘텀
        specific_days = [i * 20 for i in range(1, 11)]
        for day in specific_days:
            df[f'Momentum_{day}'] = (df['prevClose'] > df['Close'].shift(day)).astype(int)

        df['Average_Momentum'] = df[[f'Momentum_{day}' for day in specific_days]].sum(axis=1) / 10.0

        # 필요 없는 데이터 삭제 (모멘텀을 구하기 위해 과거 데이터가 필요하므로 dropna 사용)
        df.dropna(inplace=True)

        if df.empty:
            notices.append(tr(
                f"{ticker}의 데이터가 부족하여 분석에서 제외되었습니다. 시작일을 늦추거나 더 긴 데이터가 필요합니다.",
                f"{ticker} was excluded from the analysis because it has too little data. Move the start date later or provide a longer history.",
            ))
            continue

        stock_dfs[ticker] = df

        invest_list.append({
            'stock_code': ticker,
            'invest_rate': weight,
            'invest_money': 0.0,
            'investing': False,
            'avg_price': 0.0,
            'tot_amt': 0.0,
            'entry_month': "",
        })

    if not stock_dfs:
        raise ValueError(tr("분석 가능한 종목 데이터가 없습니다.", "No ticker data available for analysis."))

    # 공통 거래일 추출 (가장 짧은 기간을 가진 종목에 맞추거나 교집합 사용)
    # 여기서는 모든 티커가 공통으로 존재하는 날짜를 대상으로 함
    common_index = sorted(list(set.intersection(*[set(df.index) for df in stock_dfs.values()])))
    if not common_index:
        raise ValueError(tr("모든 종목의 공통 거래일이 존재하지 않습니다.", "The tickers have no trading days in common."))

    remain_money = initial_capital
    portfolio_equity = []
    daily_data = []
    journals = {t:[] for t in stock_dfs}

    first_currency = list(stock_dfs.values())[0].attrs.get("currency", "USD")

    # 일자별 순회
    for date in common_index:
        current_month = date.strftime("%Y%m")
        is_rebalance_day = False

        now_invest_money = 0.0

        # 1. 자산 평가 및 리밸런싱 신호 확인
        for investData in invest_list:
            ticker = investData['stock_code']
            row = stock_dfs[ticker].loc[date]

            close_p = float(row['Close'])
            prev_close_p = float(row['prevClose'])

            # 매일의 등락률 반영
            if investData['invest_money'] > 0:
                investData['invest_money'] = investData['invest_money'] * (1.0 + ((close_p - prev_close_p) / prev_close_p))

            # 새 월에 진입했는지 확인
            if investData['entry_month'] != current_month:
                investData['entry_month'] = current_month
                # is_rebalance_day = True # V2 전략은 월초에 무조건 리밸런싱하지 않고 이평선 조건이 맞을때만 할 수도 있음. 원본코드 참고.

            # 원본 코드 매도 조건:
            ma_s1 = row[f'{short_ma}ma_before']
            ma_s2 = row[f'{short_ma}ma_before2']
            ma_l1 = row[f'{long_ma}ma_before']

            investData['is_rebalance_go'] = False
            investData['target_rate'] = investData['invest_rate']

            if investData['investing'] and ma_s1 < ma_l1 and ma_s2 > ma_s1:
                is_rebalance_day = True
                investData['is_rebalance_go'] = True
                sell_rate = fix_rate + (row['Average_Momentum'] * dynamic_rate)
                investData['target_rate'] = investData['invest_rate'] * sell_rate

            elif not investData['investing'] and ma_s1 > ma_l1 and ma_s2 < ma_s1:
                is_rebalance_day = True
                investData['is_rebalance_go'] = True
                investData['target_rate'] = investData['invest_rate']

            now_invest_money += investData['invest_money']

        # 2. 리밸런싱 실행
        total_money = remain_money + now_invest_money

        if is_rebalance_day:
            # 매도 먼저 처리
            for investData in invest_list:
                if investData['is_rebalance_go']:
                    ticker = investData['stock_code']
                    row = stock_dfs[ticker].loc[date]
                    close_p = float(row['Close'])

                    target_money = total_money * investData['target_rate']
                    gap_money = target_money - investData['invest_money']

                    if gap_money < 0:
                        # 매도
                        sell_amt = int(abs(gap_money) / close_p)
                        if sell_amt > 0:
                            real_sell_money = sell_amt * close_p

                            if real_sell_money >= investData['invest_money']:
                                journals[ticker].append({"date":date.strftime("%Y-%m-%d"),"action":"SELL","qty":investData["tot_amt"],"price":close_p,"tag":"rebalance-all"})
                                # 모두 매도
                                remain_money += investData['invest_money'] * (1.0 - fee_rate)
                                investData['invest_money'] = 0.0
                                investData['investing'] = False
                                investData['tot_amt'] = 0.0
                                investData['avg_price'] = 0.0
                            else:
                                journals[ticker].append({"date":date.strftime("%Y-%m-%d"),"action":"SELL","qty":sell_amt,"price":close_p,"tag":"rebalance"})
                                # 일부 매도
                                investData['invest_money'] -= real_sell_money
                                remain_money += real_sell_money * (1.0 - fee_rate)
                                investData['tot_amt'] -= sell_amt

                            if investData['tot_amt'] <= 0:
                                investData['investing'] = False

                    investData['is_rebalance_go'] = False

            # 매수 처리
            for investData in invest_list:
                ticker = investData['stock_code']
                row = stock_dfs[ticker].loc[date]
                close_p = float(row['Close'])

                ma_s1 = row[f'{short_ma}ma_before']
                ma_s2 = row[f'{short_ma}ma_before2']
                ma_l1 = row[f'{long_ma}ma_before']

                # 매수 조건
                if not investData['investing'] and ma_s1 > ma_l1 and ma_s2 < ma_s1:
                    target_money = total_money * investData['invest_rate']
                    gap_money = target_money - investData['invest_money']

                    if gap_money > 0:
                        buy_amt = int(gap_money / close_p)

                        while remain_money < (buy_amt * close_p * (1.0 + fee_rate)):
                            if remain_money > close_p:
                                buy_amt -= 1
                            else:
                                break

                        if buy_amt > 0 and remain_money > close_p:
                            journals[ticker].append({"date":date.strftime("%Y-%m-%d"),"action":"BUY","qty":buy_amt,"price":close_p,"tag":"rebalance"})
                            real_buy_money = buy_amt * close_p
                            now_fee = real_buy_money * fee_rate

                            if investData['tot_amt'] == 0:
                                investData['avg_price'] = close_p
                                investData['tot_amt'] = buy_amt
                            else:
                                investData['avg_price'] = ((investData['avg_price'] * investData['tot_amt']) + real_buy_money) / (investData['tot_amt'] + buy_amt)
                                investData['tot_amt'] += buy_amt

                            investData['invest_money'] += real_buy_money
                            remain_money -= (real_buy_money + now_fee)
                            investData['investing'] = True

        # 평가금액 기록
        stock_eval = sum(inv['invest_money'] for inv in invest_list)
        current_total = remain_money + stock_eval
        portfolio_equity.append((date, current_total))
        daily_data.append({
            "date":         date.strftime("%Y-%m-%d"),
            "cash":         round(remain_money, 2),
            "stock_eval":   round(stock_eval, 2),
            "total_equity": round(current_total, 2),
            "invested":     round(initial_capital, 2),
        })

    daily_data = compute_running_metrics(daily_data, df.index[0])

    if not portfolio_equity:
        raise ValueError(tr("백테스트 결과가 생성되지 않았습니다.", "The backtest produced no results."))

    equity_series = pd.Series(
        [val for _, val in portfolio_equity],
        index=pd.DatetimeIndex([d for d, _ in portfolio_equity]),
        name="Portfolio"
    )

    metrics = summarize(equity_series, initial_capital, first_currency)
    metrics["name"] = strategy_title()

    global REVIEW_RESULTS
    REVIEW_RESULTS = [{"ticker":t,"name":stock_dfs[t].attrs.get("name",t),"trades":journal} for t,journal in journals.items()]
    return {
        "results": [{
            "ticker": "Portfolio",
            "name": tr("포트폴리오", "Portfolio"),
            "equity_series": equity_series,
            "metrics": metrics,
            "daily_data": daily_data,
            "currency": first_currency,
        }],
        "benchmark": None,
        "notices": notices,
    }
