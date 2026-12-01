#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$(uname -s)" = Darwin || { echo 'MACOS_BUILD_HOST_REQUIRED' >&2; exit 1; }
mkdir -p bin
xcrun swiftc -O -framework Security install/macos/VaultCrypt.swift -o bin/VaultCrypt
bin/VaultCrypt --self-test
