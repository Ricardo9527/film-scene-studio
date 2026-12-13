#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname -s)" = Darwin ] && [ "$(sysctl -n hw.optional.arm64)" = 1 ] || { echo 'Requires an Apple Silicon Mac.' >&2; exit 1; }
version=0.2.5
asset=Film-Scene-Viewfinder-$version-mac-arm64.zip
base=https://github.com/Ricardo9527/film-scene-viewfinder/releases/download/v$version
root="$HOME/Applications"
app="$root/Film Scene Viewfinder $version.app"
mkdir -p "$root"
tmp=$(mktemp -d "$root/.viewfinder-install.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
if [ "$#" -gt 0 ]; then
  [ "$1" = '--archive' ] && [ "$#" = 2 ] || { echo "Usage: $0 [--archive /absolute/path.zip]" >&2; exit 2; }
  cp "$2" "$tmp/$asset"
else
  curl --fail --show-error --location --proto '=https' --proto-redir '=https' "$base/$asset" -o "$tmp/$asset"
fi
expected=$(awk -v file="$asset" '$2==file {print $1}' ../SHA256SUMS.txt)
[ -n "$expected" ] && [ "$expected" = "$(shasum -a 256 "$tmp/$asset" | cut -d' ' -f1)" ] || { echo 'SHA-256 mismatch.' >&2; exit 1; }
ditto -xk "$tmp/$asset" "$tmp"
src="$tmp/Film Scene Viewfinder.app"
codesign --verify --deep --strict "$src"
if [ -e "$app" ] || [ -L "$app" ]; then
  [ ! -L "$app" ] && codesign --verify --deep --strict "$app" || { echo 'Invalid existing app.' >&2; exit 1; }
  changes=$(/usr/bin/rsync -rlnci "$src/" "$app/")
  extras=$(/usr/bin/rsync -rlnci "$app/" "$src/")
  [ -z "$changes$extras" ] || { echo "Different app exists at $app. No overwrite." >&2; exit 1; }
else
  mv "$src" "$app"
fi
echo "Installed: $app"
ELECTRON_RUN_AS_NODE=1 "$app/Contents/MacOS/Film Scene Viewfinder" "$PWD/setup.cjs"
