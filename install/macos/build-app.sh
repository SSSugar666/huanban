#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$(uname -s)" = Darwin || exit 1
arch=$(uname -m)
test "$arch" = arm64 || test "$arch" = x86_64
version=$(node -p 'require("./package.json").version')
shortVersion=$(node -p 'require("./package.json").version.split("-")[0]')
target=macos-arm64
test "$arch" = arm64 || target=macos-x64
out="$PWD/dist/macos-$arch"
app="$out/Huanban.app"
test ! -e "$app" || { echo 'BUILD_OUTPUT_EXISTS' >&2; exit 1; }
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/runtime" "$app/Contents/Resources/bin" "$app/Contents/Resources/src"
bash install/macos/build-core.sh
xcrun swiftc -target "$arch-apple-macosx14.0" -O -framework AppKit install/macos/Huanban.swift -o "$app/Contents/MacOS/Huanban"
cp bin/RuntimeHost bin/RuntimeShim bin/RuntimeLock bin/VaultCrypt "$app/Contents/Resources/bin/"
cp "$(command -v node)" "$app/Contents/Resources/runtime/node"
prefix=$(cd "$(dirname "$(command -v node)")/.." && pwd)
if test -f "$prefix/LICENSE"; then
  cp "$prefix/LICENSE" "$app/Contents/Resources/runtime/LICENSE"
else
  nodeVersion=$(node -p 'process.versions.node')
  curl --fail --location --proto '=https' --proto-redir '=https' --max-time 30 \
    "https://raw.githubusercontent.com/nodejs/node/v$nodeVersion/LICENSE" -o "$app/Contents/Resources/runtime/LICENSE"
fi
cp src/*.cjs src/menu.js "$app/Contents/Resources/src/"
cp package.json LICENSE THIRD_PARTY_NOTICES.md "$app/Contents/Resources/"
cp assets/huanban.png "$app/Contents/Resources/"
mkdir "$out/Huanban.iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" assets/huanban.png --out "$out/Huanban.iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" assets/huanban.png --out "$out/Huanban.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$out/Huanban.iconset" -o "$app/Contents/Resources/Huanban.icns"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>community.huanban.desktop</string>
<key>CFBundleName</key><string>换班</string>
<key>CFBundleDisplayName</key><string>换班</string>
<key>CFBundleExecutable</key><string>Huanban</string>
<key>CFBundleIconFile</key><string>Huanban.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$shortVersion</string>
<key>CFBundleVersion</key><string>$(node -p 'require("./package.json").version.match(/preview\.(\d+)/)[1]')</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
# Ad-hoc signatures are for development integrity only. They do not provide
# Developer ID trust or notarization and must not be presented as such.
for binary in "$app/Contents/Resources/bin/"* "$app/Contents/Resources/runtime/node" "$app/Contents/MacOS/Huanban"; do
  codesign --force --sign - "$binary"
done
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
"$app/Contents/MacOS/Huanban" --self-test "$out/status-window.png"
ditto -c -k --keepParent "$app" "$out/Huanban-$version-$target-development.zip"
mkdir "$out/dmg-root"
ditto "$app" "$out/dmg-root/Huanban.app"
hdiutil create -volname Huanban -fs HFS+ -srcfolder "$out/dmg-root" -format UDZO -ov "$out/Huanban-$version-$target-development.dmg" -quiet
(cd "$out" && shasum -a 256 *.zip *.dmg > SHA256SUMS)
if test -n "${GITHUB_ENV:-}"; then
  echo "MACOS_APP_BUNDLE=$app" >> "$GITHUB_ENV"
  echo "MACOS_DMG_FILE=$out/Huanban-$version-$target-development.dmg" >> "$GITHUB_ENV"
fi
