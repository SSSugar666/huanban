#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "${GITHUB_ACTIONS:-}" = true
test -n "${RUNNER_TEMP:-}"
test -f "$MACOS_DMG_FILE"
verifyError=$(mktemp "$RUNNER_TEMP/huanban-image-verify.XXXXXX")
for attempt in {1..10}; do
  if hdiutil verify "$MACOS_DMG_FILE" 2>"$verifyError"; then break; fi
  if ! /usr/bin/grep -Eq 'Resource temporarily unavailable|Resource busy' "$verifyError" || test "$attempt" = 10; then
    cat "$verifyError" >&2; exit 1
  fi
  sleep 0.5
done
mount=$(mktemp -d "$RUNNER_TEMP/huanban-dmg-check.XXXXXX")
trap 'hdiutil detach "$mount" -quiet >/dev/null 2>&1 || true' EXIT
hdiutil attach "$MACOS_DMG_FILE" -readonly -nobrowse -mountpoint "$mount" -quiet
test -x "$mount/Huanban.app/Contents/MacOS/Huanban"
MACOS_APP_BUNDLE="$mount/Huanban.app" node tools/smoke-macos-install.mjs
hdiutil detach "$mount" -quiet
if test -n "${GITHUB_ENV:-}"; then
  echo "MACOS_VERIFIED_DMG_SHA256=$(shasum -a 256 "$MACOS_DMG_FILE" | awk '{print $1}')" >> "$GITHUB_ENV"
fi
