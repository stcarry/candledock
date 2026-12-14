<div align="center">

<img src="assets/candledock-banner.png" width="1030" alt="CandleDock · Open-source charts &amp; paper trading" />

# CandleDock

로컬에서 시세를 보고 전략을 검증하는 오픈소스 차트·모의매매 앱입니다.

[English](README.md) · **한국어**

[![최신 릴리스](https://img.shields.io/github/v/release/stcarry/candledock?label=%EB%8B%A4%EC%9A%B4%EB%A1%9C%EB%93%9C&color=3182f6)](https://github.com/stcarry/candledock/releases/latest) [![라이선스](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) ![플랫폼](https://img.shields.io/badge/macOS%20%C2%B7%20Windows-%EC%A7%80%EC%9B%90-lightgrey)

**[⬇ macOS / Windows 다운로드](https://stcarry.github.io/candledock/)** · [설치 안내](https://stcarry.github.io/candledock/#install) · [모든 릴리스](https://github.com/stcarry/candledock/releases/latest)

</div>

> **변경 고지** · 이 파일은 CandleDock 기여자가 [Funnest Charts](https://github.com/funnest-xyz/funnest-charts)의 원본을 수정했습니다. CandleDock은 원본 프로젝트의 비공식 포크입니다.

## 다운로드

> **처음이세요?** [설치 안내 페이지](https://stcarry.github.io/candledock/#install)에서 내 컴퓨터에 맞는 다운로드 버튼과 따라 하기 쉬운 설치 순서를 한국어·영어로 볼 수 있어요.

바로 실행할 수 있는 빌드는 [Releases 페이지](https://github.com/stcarry/candledock/releases/latest)에 있어요. 무료이고 가입도 필요 없어요.

- **macOS** (Apple Silicon M1 이상, macOS 14 이상 · Intel Mac용은 아직 없어요)
  1. `CandleDock-<버전>-macOS-arm64.dmg`를 열고 CandleDock을 **Applications**로 끌어다 놓으세요.
  2. 처음 한 번만: Applications에서 CandleDock을 **우클릭 → 열기 → 열기**를 누르세요. Apple 공증(유료 개발자 계정 필요)을 받지 않은 앱이라 그냥 더블클릭하면 한 번 막혀요.
     막혔다면 **시스템 설정 → 개인정보 보호 및 보안**을 아래로 내려 **그래도 열기**를 누르면 돼요.
     터미널을 쓴다면 `xattr -dr com.apple.quarantine /Applications/CandleDock.app` 한 줄도 같은 효과예요.
- **Windows** (10/11, 64비트)
  1. `CandleDock-<버전>-Windows-x64-Setup.exe`를 실행하세요. 관리자 권한은 필요 없어요.
  2. **"Windows의 PC 보호"**가 뜨면 **추가 정보 → 실행**을 누르세요. 설치 파일에 코드 서명(유료 인증서 필요)이 없어서 나오는 안내예요.
  3. 설치 없이 쓰려면 `CandleDock-<버전>-Windows-x64.zip`을 원하는 폴더에 풀고 `CandleDock.exe`를 실행하세요.

내려받은 파일은 같은 페이지의 `SHA256SUMS-*.txt`와 대조할 수 있어요. 앱과 백테스트 엔진은 모두 내 컴퓨터에서 돌고,
시세는 Yahoo·Binance·Hyperliquid에서 바로 받으며, 텔레그램 토큰은 시스템 보안 저장소에만 보관돼요.
저장된 데이터는 `~/Library/Application Support/CandleDock`(macOS) 또는 `%APPDATA%\CandleDock`(Windows)에 있어요. 테마 버튼 옆 언어 버튼으로 한국어 ↔ English를 바꿀 수 있어요.
문제가 생기면 운영체제와 무엇을 눌렀는지 적어 [이슈](https://github.com/stcarry/candledock/issues)를 남겨주세요.

## 실행 및 빌드

브라우저에서 실행하려면 Node.js와 pnpm이 설치된 상태에서 다음을 실행하세요.

```sh
git clone https://github.com/stcarry/candledock.git
cd candledock
pnpm install --frozen-lockfile
pnpm dev
```

상단 **백테스트**에서 MACD, 조건 조합, JavaScript 전략을 실행할 수 있습니다. 차트의 **지표 표시 → 수식 지표 추가**에는 `sma(20)`, `(high + low) / 2`, `ema(close, 12) - ema(close, 26)` 같은 수식을 입력합니다. 수식 지표는 차트 배치와 함께 로컬에 저장됩니다. 프로그래밍으로 연동할 때는 `indicatorDefinitions`에 TypeScript 지표 정의를 전달할 수 있습니다.

macOS 14 이상에서 앱을 빌드하려면 Xcode 명령줄 도구와 Python 가상환경이 필요합니다.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r apps/backtest/legacy/requirements.txt pyinstaller
FUNNEST_BUILD_PYTHON="$PWD/.venv/bin/python" apps/desktop/build.sh
```

Windows 앱은 같은 웹 앱·브리지·백테스트 엔진을 재사용하는 Electron 셸([`electron/`](electron))이에요. Python과 Node가 설치된 Windows에서 이렇게 빌드해요.

```sh
pip install -r apps/backtest/legacy/requirements.txt pyinstaller
cd electron && npm ci && node scripts/stage.mjs && npm run dist
```

[`.github/workflows/windows-release.yml`](.github/workflows/windows-release.yml)이 CI에서 같은 일을 하고, 결과물을 조용히 설치해 스모크 테스트까지 통과해야 게시해요.

![트레이딩 차트: 십자선, 봉 단위, 라이트·다크, 캔들 색](docs/media/trading-chart.gif)

## 특징

- iframe이 아니라 내 페이지 안에서 동작해요.\
  배경, 글꼴, 상승·하락 색이 내 서비스 디자인을 따라요.
- 평단가, 미체결 주문, 체결 내역을 차트에 표시하고 드래그로 주문 가격을 바꿔요.
- 마우스와 터치 모두 지원해요.\
  핀치 줌, 길게 눌러 십자선, 관성 스크롤이 기본이에요.
- 사용자 언어에 맞춰 열려요.\
  브라우저가 한국어면 한국어와 한국 시장 기본값(한국 시간, KRX 장 시간과 호가 단위, 빨간 상승·파란 하락), 그 외에는 영어예요.\
  CandleDock 앱(툴바·가상매매·백테스트·알림·네이티브 메뉴)도 한국어와 영어를 모두 지원해요. 테마 버튼 옆 언어 버튼으로 바꿀 수 있어요.
- 특정 거래소 연결 코드는 들어 있지 않아요.\
  `Datafeed` 인터페이스 하나로 어떤 거래소·증권사든 연결해요.

## 시작하기

```bash
npm i @funnest/charts-react
```

```tsx
import { FnChart } from '@funnest/charts-react';

<div style={{ height: 600 }}>
  <FnChart datafeed={myDatafeed} symbol="005930" resolution="1D" />
</div>
```

React에서는 패키지 하나면 돼요.\
엔진, 트레이딩 UI, 차트 계산은 자동으로 같이 설치돼요.

## 대시보드 차트

![마우스를 따라 값을 보여주는 차트 컴포넌트](docs/media/components.gif)

수익률 카드, 관심종목, 포트폴리오처럼 트레이딩 화면까지는 필요 없을 때 써요.\
SVG로 그려서 서버 렌더링에도 안전해요.

```tsx
import { LineChart, ReferenceLine, Point } from '@funnest/charts-react';

<LineChart series={[{ id: 'price', data: prices }]} area="gradient" scrubber={{ showValues: true }}>
  <ReferenceLine dataY={avgPrice} label="평단가" />
  <Point seriesId="price" dataX={prices.length - 1} pulse />
</LineChart>
```

| 컴포넌트 | 용도 |
|---|---|
| `LineChart` · `AreaChart` · `BarChart` | 가격 흐름, 자산 구성(`stacked`), 손익과 거래량, 가로 막대 순위(`layout="horizontal"`) |
| `CandlestickChart` | 종목 카드와 대시보드에 넣는 작은 캔들 차트(거래량 포함) |
| `DonutChart` | 자산 비중을 도넛(또는 파이)으로, 가운데에 합계 |
| `TreemapChart` | 시가총액으로 크기, 등락률로 색을 정하는 마켓맵 |
| `PercentageBarChart` | 포트폴리오 비중, 매수·매도 체결 강도, 여러 줄·세로 막대 |
| `CartesianChart` | `Line`, `Area`, `BarPlot`, 축, 표시를 직접 조합, y축 여러 개(`yAxisId`)와 `[low, high]` 범위(띠·떠 있는 막대) |
| `XAxis` · `YAxis` · `Scrubber` · `PeriodSelector` | 축, 값 말풍선이 따라오는 포인터, 기간 탭 |
| `ReferenceLine` · `Point` · `Legend` | 평단가·목표가 선, 매수·매도 표시, 범례 |

## 패키지

| 패키지 | 설명 |
|---|---|
| [`@funnest/charts-react`](packages/react) | React용 `<FnChart />` 트레이딩 차트와 SVG 차트 컴포넌트 |
| [`@funnest/charts-ui`](packages/ui) | 프레임워크와 상관없이 쓰는 트레이딩 차트 위젯(`createTradingChart`) |
| [`@funnest/charts`](packages/core) | Canvas 엔진, 지표, 실시간 연결 도구 |
| [`@funnest/charts-viz`](packages/viz) | 웹과 React Native가 같이 쓰는 차트 계산 |
| [`@funnest/charts-cli`](packages/cli) | `funnest-charts` 명령: 스펙 검사, SVG·PNG·HTML 렌더, React 코드 생성 |
| [`@funnest/charts-mcp`](packages/mcp) | Claude Code, Cursor 같은 AI 도구용 MCP 서버 |

## AI · CLI · MCP

```bash
npx @funnest/charts-cli render spec.json --out chart.png      # 스펙 → PNG / SVG / HTML / React 코드
claude mcp add funnest-charts -- npx -y @funnest/charts-mcp   # Claude Code에 MCP 서버 추가
```

에이전트용 스킬은 [`skills/funnest-charts`](skills/funnest-charts/SKILL.md)에 있어요.\
AI용 요약은 [`/llms.txt`](https://charts.funnest.xyz/llms.txt)에 있어요.

## 테마

트레이딩 차트는 기본으로 OS의 라이트·다크 설정을 따르고, 바뀌면 바로 전환해요(`colorScheme: 'system'`).\
`'light'`나 `'dark'`로 고정하거나, `theme`으로 색을 덮어쓸 수 있어요.\
SVG 차트 컴포넌트는 페이지의 `color-scheme`과 `--fnv-*` CSS 변수를 따라요.

## 언어

`locale`을 지정하지 않으면 브라우저가 한국어일 때 한국어, 그 외에는 영어로 열려요.
상승·하락 색도 따라가요: 한국어면 빨간 상승·파란 하락, 그 외에는 초록 상승·빨간 하락이에요(`direction: 'kr' | 'global'`로 직접 정할 수 있어요).
`strings`로 원하는 문구만 바꾸거나, 모든 문구를 다른 언어로 번역해 넣을 수 있어요(`STRINGS.en`에서 시작하세요).

```tsx
<FnChart datafeed={myDatafeed} symbol="005930" locale="ko" strings={{ addIndicator: '보조지표' }} />
```

## 원본 출처

차트 왼쪽 아래의 Funnest 배지는 원본 프로젝트에 대한 출처 표시입니다. 원본 엔진과 SDK 문서는 [Funnest Charts](https://charts.funnest.xyz/)에서 볼 수 있습니다.

## 개발

```bash
pnpm install
pnpm dev          # 플레이그라운드 (http://127.0.0.1:4328)
pnpm site         # 소개 사이트와 문서 (http://localhost:3100)
pnpm test         # 단위 테스트
pnpm test:site    # 사이트 빌드와 브라우저 확인
pnpm typecheck
pnpm build
```

아래 SDK 예제의 `@funnest/*`는 원본 프로젝트 패키지입니다.

웹 사이트를 배포할 때는 `NEXT_PUBLIC_SITE_URL`을 실제 사이트 주소로 지정하면 공유 배너를 표시합니다.

## 라이선스

코드는 [Apache-2.0](LICENSE)이에요.\
Funnest 이름과 로고는 상표라서 라이선스에 포함되지 않아요([NOTICE](NOTICE)).

[수정 파일 및 변경 고지](MODIFICATIONS.md)
