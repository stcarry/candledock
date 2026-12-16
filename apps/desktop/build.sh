#!/bin/zsh
# Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
set -eu
ROOT="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
STAGE="${FUNNEST_STAGE:-/private/tmp/candledock-build}"
APP="$STAGE/CandleDock.app"
cd "$ROOT"
pnpm --filter playground exec vite build --config vite.desktop.config.ts
# Demo symbol logos are other companies' trademarks (see scripts/fetch-logos.mjs): never ship them in a release.
rm -rf apps/playground/dist-desktop/logos
python3 - <<'PYBUILD'
from pathlib import Path
p=Path('apps/playground')
s=(p/'index.html').read_text()
s=s.replace('<link rel="stylesheet" href="/src/style.css" />','<link rel="stylesheet" href="app.css" />')
s=s.replace('<script type="module" src="/src/main.ts"></script>','<script src="app.js"></script>')
s=s.replace('/candledock-icon.png','candledock-icon.png')
(p/'dist-desktop/index.html').write_text(s)
PYBUILD
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/Web" "$STAGE/module-cache"
xcrun swiftc -swift-version 6 -default-isolation MainActor -enable-upcoming-feature NonisolatedNonsendingByDefault -parse-as-library -O -target "${FUNNEST_ARCH:-$(uname -m)}-apple-macosx14.0" -module-cache-path "$STAGE/module-cache" apps/desktop/L10n.swift apps/desktop/MarketAPI.swift apps/desktop/CryptoAPI.swift apps/desktop/NativeFileReader.swift apps/desktop/BacktestWorker.swift apps/desktop/TelegramAlerts.swift apps/desktop/App.swift -o "$APP/Contents/MacOS/CandleDock" -framework AppKit -framework WebKit -framework UserNotifications -framework Security
mkdir -p "$STAGE/AppIcon.iconset"
for icon_size in 16 32 128 256 512; do
  sips -z "$icon_size" "$icon_size" apps/playground/public/candledock-icon.png --out "$STAGE/AppIcon.iconset/icon_${icon_size}x${icon_size}.png" >/dev/null
  retina_size=$((icon_size * 2))
  sips -z "$retina_size" "$retina_size" apps/playground/public/candledock-icon.png --out "$STAGE/AppIcon.iconset/icon_${icon_size}x${icon_size}@2x.png" >/dev/null
done
iconutil -c icns "$STAGE/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"
cp apps/desktop/bridge.js "$APP/Contents/Resources/bridge.js"
SOURCE_FINGERPRINT="$(python3 apps/backtest/fingerprint.py)"
CACHED_FINGERPRINT="$(cat "$STAGE/python-dist/BacktestWorker/source.fingerprint" 2>/dev/null || true)"
if [[ ! -x "$STAGE/python-dist/BacktestWorker/BacktestWorker" || "$SOURCE_FINGERPRINT" != "$CACHED_FINGERPRINT" || "${FUNNEST_REBUILD_PYTHON:-0}" == 1 ]]; then
  apps/backtest/build-worker.sh
else
  MPLCONFIGDIR="$STAGE/backtest-cache/matplotlib" FUNNEST_BACKTEST_DATA="$STAGE/backtest-cache/user-data" "${FUNNEST_BUILD_PYTHON:-python3}" apps/backtest/worker.py --build-web apps/playground/dist-desktop/backtest ko
  MPLCONFIGDIR="$STAGE/backtest-cache/matplotlib" FUNNEST_BACKTEST_DATA="$STAGE/backtest-cache/user-data" "${FUNNEST_BUILD_PYTHON:-python3}" apps/backtest/worker.py --build-web apps/playground/dist-desktop/backtest-en en
fi
rsync -a --delete "$STAGE/python-dist/BacktestWorker/" "$APP/Contents/Resources/Backtest/"
rsync -a --delete apps/playground/dist-desktop/ "$APP/Contents/Resources/Web/"
cp LICENSE "$APP/Contents/Resources/LICENSE"
cp NOTICE "$APP/Contents/Resources/NOTICE"
cp MODIFICATIONS.md "$APP/Contents/Resources/MODIFICATIONS.md"
cp reference/trade-import-example.csv "$APP/Contents/Resources/trade-import-example.csv"
cp apps/playground/node_modules/preact/LICENSE "$APP/Contents/Resources/PREACT-LICENSE"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.candledock.desktop</string>
<key>CFBundleName</key><string>CandleDock</string>
<key>CFBundleDisplayName</key><string>CandleDock</string>
<key>CFBundleIconFile</key><string>AppIcon.icns</string>
<key>CFBundleExecutable</key><string>CandleDock</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0.1</string>
<key>CFBundleVersion</key><string>3</string>
<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>CandleDock Window</string><key>CFBundleURLSchemes</key><array><string>candledock</string></array></dict></array>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSHumanReadableCopyright</key><string>CandleDock contributors · Based on Funnest Charts (Apache-2.0)</string>
</dict></plist>
PLIST
xattr -cr "$APP"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
print "$APP"
