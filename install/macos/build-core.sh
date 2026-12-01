#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$(uname -s)" = Darwin || { echo 'MACOS_BUILD_HOST_REQUIRED' >&2; exit 1; }
mkdir -p bin
target="$(uname -m)-apple-macosx14.0"
xcrun clang -target "$target" -O2 -c install/macos/ProcessIdentity.c -o bin/ProcessIdentity.o
xcrun clang -target "$target" -O2 install/macos/RuntimeLock.c -o bin/RuntimeLock
xcrun swiftc -target "$target" -O -framework AppKit install/macos/RuntimeHost.swift bin/ProcessIdentity.o -o bin/RuntimeHost
xcrun swiftc -target "$target" -O install/macos/RuntimeShim.swift bin/ProcessIdentity.o -o bin/RuntimeShim
bin/RuntimeShim --owner-self-test
xcrun swiftc -target "$target" -O -framework Security install/macos/VaultCrypt.swift -o bin/VaultCrypt
bin/VaultCrypt --self-test
