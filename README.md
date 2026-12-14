<div align="center">

<img src="assets/candledock-banner.png" width="1030" alt="CandleDock · Open-source charts &amp; paper trading" />

# CandleDock

An open-source desktop app for market charts, paper trading, and backtesting.

**English** · [한국어](README.ko.md)

</div>

> **Modification notice** · CandleDock contributors modified this file from [Funnest Charts](https://github.com/funnest-xyz/funnest-charts). CandleDock is an independent fork.

## Run and build

With Node.js and pnpm installed, start the browser app with:

```sh
git clone https://github.com/stcarry/candledock.git
cd candledock
pnpm install --frozen-lockfile
pnpm dev
```

Use **Backtest** for MACD, rule-based, or JavaScript strategies. To add an indicator, open **Indicators → Add formula indicator** (**지표 표시 → 수식 지표 추가** in Korean) and enter a formula such as `sma(20)`, `(high + low) / 2`, or `ema(close, 12) - ema(close, 26)`. Formulas are stored locally with the chart layout. Integrations can also supply TypeScript indicator definitions through `indicatorDefinitions`.

To build the app on macOS 14 or newer, install the Xcode command-line tools and use a Python virtual environment.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r apps/backtest/legacy/requirements.txt pyinstaller
FUNNEST_BUILD_PYTHON="$PWD/.venv/bin/python" apps/desktop/build.sh
```

![Trading chart: crosshair, intervals, light/dark and candle colors](docs/media/trading-chart.gif)

## Why

- Runs in your page, not an iframe.\
  Background, fonts and up/down colors follow your design tokens.
- Positions, open orders and fills on the chart, with drag-to-modify orders.
- Mouse and touch: pinch zoom, long-press crosshair, inertial scrolling.
- Speaks your user's language: English, or Korean for a Korean browser, with matching up/down colors.\
  The CandleDock app itself (toolbar, paper trading, backtest, alerts, native menus) ships in both languages too; the button next to the theme switch changes it.\
  Korean market defaults when it's Korean: KST, KRX sessions and tick sizes, red-up / blue-down.
- No exchange code inside.\
  Connect any exchange or broker through one `Datafeed` interface.

## Quick start

```bash
npm i @funnest/charts-react
```

```tsx
import { FnChart } from '@funnest/charts-react';

<div style={{ height: 600 }}>
  <FnChart datafeed={myDatafeed} symbol="005930" resolution="1D" />
</div>
```

One package is enough for React.\
It brings in the engine, the trading UI and the chart math automatically.

## Dashboard charts

![Chart components following the pointer](docs/media/components.gif)

For return cards, watchlists and portfolios that don't need a full trading screen.\
They are SVG and safe for server rendering.

```tsx
import { LineChart, ReferenceLine, Point } from '@funnest/charts-react';

<LineChart series={[{ id: 'price', data: prices }]} area="gradient" scrubber={{ showValues: true }}>
  <ReferenceLine dataY={avgPrice} label="Avg. price" />
  <Point seriesId="price" dataX={prices.length - 1} pulse />
</LineChart>
```

| Component | Use |
|---|---|
| `LineChart` · `AreaChart` · `BarChart` | Price history, composition (`stacked`), P&L and volume, horizontal rankings (`layout="horizontal"`) |
| `CandlestickChart` | A small candlestick chart with volume for cards and dashboards |
| `DonutChart` | Portfolio shares as a ring (or a pie), total in the middle |
| `TreemapChart` | Market maps: tiles sized by market cap, colored by change |
| `PercentageBarChart` | Portfolio weights, buy/sell pressure, several rows or vertical columns |
| `CartesianChart` | Compose your own from `Line`, `Area`, `BarPlot`, axes and annotations; several y axes (`yAxisId`) and `[low, high]` ranges for bands and floating bars |
| `XAxis` · `YAxis` · `Scrubber` · `PeriodSelector` | Axes, pointer tracking with value tooltips, period tabs |
| `ReferenceLine` · `Point` · `Legend` | Average/target price lines, trade markers, legends |

## Packages

| Package | What it is |
|---|---|
| [`@funnest/charts-react`](packages/react) | React: the `<FnChart />` trading chart and the SVG chart components |
| [`@funnest/charts-ui`](packages/ui) | Trading chart widget for any framework (`createTradingChart`) |
| [`@funnest/charts`](packages/core) | Canvas engine, indicators and realtime helpers |
| [`@funnest/charts-viz`](packages/viz) | Platform-neutral chart math shared by web and React Native |
| [`@funnest/charts-cli`](packages/cli) | `funnest-charts` command: validate specs, render SVG/PNG/HTML, generate React code |
| [`@funnest/charts-mcp`](packages/mcp) | MCP server for AI tools such as Claude Code and Cursor |

## AI · CLI · MCP

```bash
npx @funnest/charts-cli render spec.json --out chart.png      # spec → PNG / SVG / HTML / React code
claude mcp add funnest-charts -- npx -y @funnest/charts-mcp   # add the MCP server to Claude Code
```

The agent skill is in [`skills/funnest-charts`](skills/funnest-charts/SKILL.md).\
A summary for LLMs is at [`/llms.txt`](https://charts.funnest.xyz/llms.txt).

## Theme

The trading chart follows the OS light/dark setting by default and switches live (`colorScheme: 'system'`).\
Pin it with `'light'` or `'dark'`, or override colors with `theme`.\
The SVG components follow the page's `color-scheme` and the `--fnv-*` CSS variables.

## Language

With no `locale`, the widget uses Korean for a browser set to Korean and English for everyone else.
Up/down colors follow it: red up · blue down for Korean, green up · red down otherwise (`direction: 'kr' | 'global'` to choose).
Replace any word with `strings`, or translate all of them for your language (start from `STRINGS.en`):

```tsx
import { STRINGS } from '@funnest/charts-ui';

<FnChart datafeed={myDatafeed} symbol="AAPL" locale="en" strings={{ addIndicator: 'Add study' }} />
```

## Upstream attribution

The chart's Funnest badge credits the upstream project. See [Funnest Charts](https://charts.funnest.xyz/) for the engine and SDK documentation.

## Development

```bash
pnpm install
pnpm dev          # playground (http://127.0.0.1:4328)
pnpm site         # website and docs (http://localhost:3100)
pnpm test         # unit tests
pnpm test:site    # build the website and run browser checks
pnpm typecheck
pnpm build
```

The `@funnest/*` SDK examples refer to upstream packages.

Set `NEXT_PUBLIC_SITE_URL` to the deployed site URL to include the banner in social previews.

## License

Code is [Apache-2.0](LICENSE).\
The Funnest name and logos are trademarks and are not covered by the license ([NOTICE](NOTICE)).

[Modified files and notices](MODIFICATIONS.md)
