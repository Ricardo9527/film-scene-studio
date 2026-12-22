#!/bin/bash
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd -P)"
# Build zstd for the same deployment target as the app, without a runtime Homebrew dependency.
cache="$src/../../Build/spz-deps/$(uname -m)-macos14"
lib="$cache/zstd-1.5.7/lib"
if [[ ! -f "$lib/libzstd.a" || ! -f "$lib/zstd_errors.h" ]]; then
    mkdir -p "$cache"
    archive="$cache/zstd-1.5.7.tar.gz"
    if [[ ! -f "$archive" ]]; then
        curl -fLsS https://github.com/facebook/zstd/releases/download/v1.5.7/zstd-1.5.7.tar.gz -o "$archive.part"
        mv "$archive.part" "$archive"
    fi
    echo "eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3  $archive" | shasum -a 256 -c -
    # The upstream makefile splits absolute paths containing spaces.
    work="$(mktemp -d /private/tmp/film-scene-zstd.XXXXXX)"
    trap 'rm -rf "$work"' EXIT
    tar -xzf "$archive" -C "$work"
    sourceLib="$work/zstd-1.5.7/lib"
    MACOSX_DEPLOYMENT_TARGET=14.0 make -C "$sourceLib" -j"$(sysctl -n hw.logicalcpu)" libzstd.a
    mkdir -p "$lib"
    cp "$sourceLib/zstd.h" "$sourceLib/zstd_errors.h" "$sourceLib/libzstd.a" "$lib/"
fi
xcrun clang++ -O3 -ffile-prefix-map="$src"=spz -std=c++17 -mmacosx-version-min=14.0 -I"$lib" \
  "$src"/{convert.cpp,load-spz.cc,splat-types.cc,splat-c-types.cc} "$lib/libzstd.a" -lz -o "$1"
/usr/bin/codesign --force --sign - "$1"
