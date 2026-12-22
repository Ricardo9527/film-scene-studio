#!/bin/bash
set -euo pipefail
version=0.3.13
archive=""
mcp=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --archive) [[ $# -ge 2 ]] || exit 2; archive="$2"; shift 2 ;;
    --with-mcp) mcp=true; shift ;;
    *) echo "Usage: $0 [--archive path.zip] [--with-mcp]" >&2; exit 2 ;;
  esac
done
[[ "$(uname -s)" == Darwin && "$(sysctl -n hw.optional.arm64)" == 1 ]] || { echo 'Requires an Apple Silicon Mac.' >&2; exit 1; }
os="$(/usr/bin/sw_vers -productVersion)"
[[ "${os%%.*}" -ge 14 ]] || { echo 'Requires macOS 14 or later.' >&2; exit 1; }
variant=mac
if [[ "${os%%.*}" -lt 27 ]]; then variant=mac-system; fi
asset="Film-Scene-Studio-$version-$variant-arm64.zip"
base="https://github.com/Ricardo9527/film-scene-studio/releases/download/v$version"
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$HOME/Applications"
app="$root/Film Scene Studio.app"
if [[ -e "/Applications/Film Scene Studio.app" ]]; then
  echo 'Studio is already installed in /Applications. Keep the existing app or replace it manually after saving your work.' >&2
  exit 1
fi
mkdir -p "$root"
tmp="$(mktemp -d "$root/.film-scene.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
if [[ -n "$archive" ]]; then
  cp "$archive" "$tmp/$asset"
else
  curl --fail --show-error --location --proto '=https' --proto-redir '=https' "$base/$asset" -o "$tmp/$asset"
fi
expected="$(awk -v file="$asset" '$2==file {print $1}' "$here/../SHA256SUMS.txt")"
[[ -n "$expected" && "$expected" == "$(shasum -a 256 "$tmp/$asset" | cut -d' ' -f1)" ]] || { echo 'SHA-256 mismatch.' >&2; exit 1; }
/usr/bin/ditto -xk "$tmp/$asset" "$tmp"
src="$tmp/Film Scene Studio.app"
/usr/bin/codesign --verify --deep --strict "$src"
[[ "$(/usr/bin/plutil -extract CFBundleShortVersionString raw "$src/Contents/Info.plist")" == "$version" ]]
if [[ -e "$app" || -L "$app" ]]; then
  [[ ! -L "$app" ]] && /usr/bin/codesign --verify --deep --strict "$app" || { echo 'Invalid existing app.' >&2; exit 1; }
  changes="$(/usr/bin/rsync -rlnci "$src/" "$app/")"
  extras="$(/usr/bin/rsync -rlnci "$app/" "$src/")"
  [[ -z "$changes$extras" ]] || { echo 'Different app exists. No overwrite.' >&2; exit 1; }
else
  mv "$src" "$app"
fi
echo "Installed $app"
if [[ "$mcp" == true ]]; then
  node "$here/setup.cjs" --server "$app/Contents/Resources/MCP/server.mjs" --register
fi
