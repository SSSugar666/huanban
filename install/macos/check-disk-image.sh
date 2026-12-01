#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "${GITHUB_ACTIONS:-}" = true
test -n "${RUNNER_TEMP:-}"
test -f "$MACOS_DMG_FILE"
mount=$(mktemp -d "$RUNNER_TEMP/huanban-dmg-check.XXXXXX")
trap 'hdiutil detach "$mount" -quiet >/dev/null 2>&1 || true' EXIT
hdiutil attach "$MACOS_DMG_FILE" -readonly -nobrowse -mountpoint "$mount" -quiet
test -x "$mount/Huanban.app/Contents/MacOS/Huanban"
MACOS_APP_BUNDLE="$mount/Huanban.app" node tools/smoke-macos-install.mjs
hdiutil detach "$mount" -quiet
