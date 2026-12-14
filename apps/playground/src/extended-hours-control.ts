import type {TradingChart} from '@funnest/charts-ui';
import {supportsExtendedHours} from './datafeeds/extended-hours';
import type {YahooDatafeed} from './datafeeds/yahoo';
import {createT} from './i18n';

const t = createT({
  ko: {title:'미국 주식 프리마켓과 애프터마켓 봉 표시',unavailable:'지원되는 미국 주식의 분봉·시간봉에서 사용할 수 있습니다.',failed:'장외 시세 설정을 바꾸지 못했습니다. 시세 연결을 확인해주세요.'},
  en: {title:'Show pre-market and after-hours bars for US stocks',unavailable:'Available on intraday (minute/hour) charts of supported US stocks.',failed:'Could not change the extended-hours setting. Check your data connection.'},
});

export const EXTENDED_HOURS_KEY = 'fnc-extended-hours';

const sessionColors = {
  pre: 'rgba(245, 158, 11, 0.12)',
  post: 'rgba(99, 102, 241, 0.12)',
};

export function mountExtendedHours(widget: TradingChart, feed: YahooDatafeed, toast: (text: string) => void) {
  const {chart} = widget;
  const button = document.querySelector<HTMLButtonElement>('#extended-hours')!;
  const legend = document.getElementById('extended-hours-legend')!;
  let loading = false;
  let switching = false;

  function sync() {
    const available = supportsExtendedHours(chart.symbolInfo,chart.currentResolution);
    const enabled = available && feed.extendedHours;
    button.disabled = !available || loading || switching;
    button.setAttribute('aria-pressed',String(enabled));
    button.title = available ? t('title') : t('unavailable');
    legend.hidden = !enabled;
  }

  button.onclick = async () => {
    const symbol = chart.symbolInfo, resolution = chart.currentResolution;
    if (!symbol || !resolution || !supportsExtendedHours(symbol,resolution) || switching || loading) return;
    const previous = feed.extendedHours;
    switching = true;
    feed.extendedHours = !previous;
    sync();
    try {
      await widget.setSymbol(symbol.symbol,resolution);
      localStorage.setItem(EXTENDED_HOURS_KEY,feed.extendedHours ? 'on' : 'off');
    } catch {
      feed.extendedHours = previous;
      if (chart.symbolInfo?.symbol === symbol.symbol && chart.currentResolution === resolution) {
        await widget.setSymbol(symbol.symbol,resolution).catch(() => {});
      }
      toast(t('failed'));
    } finally {
      switching = false;
      sync();
    }
  };

  chart.on('symbolChange',sync);
  chart.on('loadingChange',value => {
    loading = value;
    sync();
  });
  chart.addOverlay({layer:'below',render:({painter,coords}) => {
    const {from,to} = chart.timeScale.visibleRange();
    const halfWidth = chart.timeScale.barSpacing / 2;
    const {ctx} = painter;
    for (let i = Math.max(0,from); i <= to && i < chart.bars.length; i++) {
      const bar = chart.bars[i]!;
      if (bar.marketSession !== 'pre' && bar.marketSession !== 'post') continue;
      ctx.fillStyle = sessionColors[bar.marketSession];
      ctx.fillRect(coords.timeToX(bar.time)-halfWidth,0,halfWidth*2,coords.height);
    }
  }});
  sync();
}
