#!/bin/zsh
# Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
set -eu
ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
cd "$ROOT"
PYTHON="${FUNNEST_BUILD_PYTHON:-python3}"
STAGE="${FUNNEST_STAGE:-/private/tmp/candledock-build}"
mkdir -p "$STAGE/backtest-cache" "$STAGE/legacy-source"
rsync -a --delete --delete-excluded --exclude '__pycache__/' --exclude 'portfolios.json' --exclude 'dashboard_history.json' --exclude '.env*' "$ROOT/apps/backtest/legacy/" "$STAGE/legacy-source/"
export MPLCONFIGDIR="$STAGE/backtest-cache/matplotlib"
export FUNNEST_BACKTEST_DATA="$STAGE/backtest-cache/user-data"
"$PYTHON" apps/backtest/worker.py --build-web apps/playground/dist-desktop/backtest ko
"$PYTHON" apps/backtest/worker.py --build-web apps/playground/dist-desktop/backtest-en en
"$PYTHON" -m PyInstaller --noconfirm --clean --onedir --name BacktestWorker \
 --distpath "$STAGE/python-dist" --workpath "$STAGE/python-build" --specpath "$STAGE" \
 --paths "$ROOT/apps/backtest/legacy" \
 --add-data "$STAGE/legacy-source:legacy" \
 --add-data "$ROOT/apps/backtest/integration.js:." \
 --collect-submodules strategies --collect-submodules data --collect-submodules utils \
 --hidden-import app --hidden-import jinja2 --hidden-import multipart \
 --hidden-import data.us_fetcher --hidden-import data.kr_fetcher --hidden-import data.hyperliquid_fetcher \
 --collect-all pykrx --collect-data yfinance \
 --exclude-module tkinter --exclude-module IPython --exclude-module pytest \
 apps/backtest/worker.py > "$STAGE/python-build.log" 2>&1
python3 apps/backtest/fingerprint.py > "$STAGE/python-dist/BacktestWorker/source.fingerprint"
print "$STAGE/python-dist/BacktestWorker/BacktestWorker"
