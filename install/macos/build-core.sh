#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$(uname -s)" = Darwin || { echo 'MACOS_BUILD_HOST_REQUIRED' >&2; exit 1; }
mkdir -p bin
xcrun clang -O2 -c install/macos/ProcessIdentity.c -o bin/ProcessIdentity.o
xcrun clang -O2 install/macos/RuntimeLock.c -o bin/RuntimeLock
xcrun swiftc -O -framework AppKit install/macos/RuntimeHost.swift bin/ProcessIdentity.o -o bin/RuntimeHost
xcrun swiftc -O install/macos/RuntimeShim.swift bin/ProcessIdentity.o -o bin/RuntimeShim
xcrun swiftc -O -framework Security install/macos/VaultCrypt.swift -o bin/VaultCrypt
bin/VaultCrypt --self-test
