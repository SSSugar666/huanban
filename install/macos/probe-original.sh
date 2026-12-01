#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$(uname -s)" = Darwin || exit 1
test -n "${RUNNER_TEMP:-}" || { echo 'CI_TEMP_REQUIRED' >&2; exit 1; }
work=$(mktemp -d "$RUNNER_TEMP/huanban-original.XXXXXX")
mount="$work/mount"
mkdir "$mount"
trap 'hdiutil detach "$mount" -quiet >/dev/null 2>&1 || true' EXIT
curl --fail --location --proto '=https' --proto-redir '=https' --retry 2 \
  https://persistent.oaistatic.com/codex-app-prod/Codex.dmg -o "$work/original.dmg"
hdiutil attach "$work/original.dmg" -readonly -nobrowse -mountpoint "$mount" -quiet
app=$(find "$mount" -maxdepth 1 -name '*.app' -type d -print -quit)
test -n "$app"
codesign --verify --deep --strict "$app"
ditto "$app" "$work/Original.app"
hdiutil detach "$mount" -quiet
node tools/probe-macos-original.mjs "$work/Original.app" "$work/report.json"
echo "HUANBAN_ORIGINAL_APP=$work/Original.app" >> "$GITHUB_ENV"
echo "HUANBAN_ORIGINAL_REPORT=$work/report.json" >> "$GITHUB_ENV"
