# CandleDock modification notices

This independent app is based on [Funnest Charts](https://github.com/funnest-xyz/funnest-charts).
The starting revision was `3c43b6e21b7e6e2e21879bebc461a23eae8d45cd`. The original [LICENSE](LICENSE) and [NOTICE](NOTICE) apply to the upstream code. The chart's Funnest badge credits that project.

CandleDock contributors added local market feeds, indicators, paper trading and backtesting. The public edition uses the CandleDock name, generated icon and README banner. The Funnest project branding is preserved where it identifies the upstream source or credits the chart engine.

## Modified files

The source files below contain a modification notice. The replacement Apple touch icon carries the notice in PNG metadata. The former site favicon at `apps/site/app/icon.svg` was replaced by `apps/site/app/icon.png`.
Standalone Funnest product logos and social cards were removed from `brand/` and `apps/site/public/`. The original artwork remains available in the upstream repository.
The upstream npm release workflow was removed from this edition. The `@funnest/*` package names identify the upstream SDK.

- `.gitignore`
- `README.ko.md`
- `README.md`
- `apps/backtest/build-worker.sh`
- `apps/backtest/worker.py`
- `apps/desktop/App.swift`
- `apps/desktop/TelegramAlerts.swift`
- `apps/desktop/build.sh`
- `apps/playground/index.html`
- `apps/playground/multi.html`
- `apps/playground/react.html`
- `apps/playground/server/market-api.mjs`
- `apps/playground/src/datafeeds/binance.ts`
- `apps/playground/src/demo-account.ts`
- `apps/playground/src/legacy-review.ts`
- `apps/playground/src/main.ts`
- `apps/playground/src/mock-datafeed.ts`
- `apps/playground/src/react-demo.tsx`
- `apps/playground/src/site/market-bar.ts`
- `apps/playground/src/site/status-bar.ts`
- `apps/playground/src/style.css`
- `apps/playground/src/telegram-alerts.ts`
- `apps/playground/vite.config.ts`
- `apps/playground/vite.desktop.config.ts`
- `apps/site/app/(ko)/docs/layout.tsx`
- `apps/site/app/(ko)/layout.tsx`
- `apps/site/app/apple-icon.png`
- `apps/site/app/en/layout.tsx`
- `apps/site/components/github-button.tsx`
- `apps/site/components/landing.tsx`
- `apps/site/components/logo.tsx`
- `apps/site/components/site-nav.tsx`
- `apps/site/lib/meta.ts`
- `apps/site/public/llms.txt`
- `brand/README.md`
- `package.json`
- `packages/core/src/chart.ts`
- `packages/core/src/index.ts`
- `packages/core/src/indicators/definitions.ts`
- `packages/core/src/indicators/manager.ts`
- `packages/core/src/interaction.ts`
- `packages/core/src/objects/drawings.ts`
- `packages/core/src/objects/trading.ts`
- `packages/core/src/objects/types.ts`
- `packages/core/src/render/indicator-draw.ts`
- `packages/core/src/render/renderer.ts`
- `packages/core/src/types.ts`
- `packages/mcp/src/personal-server.ts`
- `packages/ui/src/components/drawing-toolbar.tsx`
- `packages/ui/src/components/indicator-dialogs.tsx`
- `packages/ui/src/styles.ts`
- `packages/ui/src/trading-chart.tsx`
- `scripts/og.mjs`
- `vitest.config.ts`
