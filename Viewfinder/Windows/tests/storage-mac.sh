#!/bin/bash
set -euo pipefail
src="$(cd "$(dirname "$0")/../.." && pwd -P)"
source "$src/Tests/studio-test-sources.sh"
xcrun swiftc -j "$(getconf _NPROCESSORS_ONLN)" -parse-as-library -module-cache-path "$1/modules" -lsqlite3 \
  "${archive_sources[@]}" "$src/Windows/tests/storage-mac.swift" -o "$1/check-mac"
TMPDIR="$1/" "$1/check-mac" "$1/source.filmscene" "$1/windows.filmscene" "$1/edited.filmscene" "$1/mac.filmscene"
