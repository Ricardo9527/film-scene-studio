#!/bin/bash
set -euo pipefail

if [[ "$#" != 2 ]]; then
  echo "Usage: $0 <WebKit ZIP cache directory> <build staging directory>" >&2
  exit 2
fi

revision='329615@main'
platform='mac-golden-gate-arm64-release'
sha256='122517013548757ffc979c68dc6e497de41015403067eede4a7bbf0a8511f466'
url="https://s3-us-west-2.amazonaws.com/minified-archives.webkit.org/$platform/$revision.zip"

mkdir -p "$1" "$2"
cache="$(cd "$1" && pwd -P)"
stage="$(cd "$2" && pwd -P)"
archive="$cache/$platform-$revision.zip"
if [[ -e "$stage/Release" || -L "$stage/Release" ]]; then
  echo "WebKit staging directory already contains Release: $stage" >&2
  exit 1
fi

verify_archive() {
  local checksum
  [[ -f "$1" ]] || return 1
  checksum="$(/usr/bin/shasum -a 256 < "$1")" || return 1
  [[ "${checksum%% *}" == "$sha256" ]]
}

if ! verify_archive "$archive"; then
  partial="$(mktemp "$cache/.webkit-archive.XXXXXX")"
  trap 'rm -f "$partial"' EXIT
  if [[ -n "${FILM_SCENE_WEBKIT_ARCHIVE:-}" ]]; then
    /bin/cp "$FILM_SCENE_WEBKIT_ARCHIVE" "$partial"
  else
    /usr/bin/curl --fail --silent --show-error --location --retry 3 \
      --proto '=https' --proto-redir '=https' --output "$partial" "$url"
  fi
  if ! verify_archive "$partial"; then
    echo "WebKit archive SHA-256 mismatch for $platform $revision" >&2
    exit 1
  fi
  /bin/mv -fh "$partial" "$archive"
fi

# macOS tar restores AppleDouble metadata used by the framework signatures.
# These are the only top-level runtime products read from the pinned archive.
/usr/bin/tar -xf "$archive" -C "$stage" -- \
  Release/JavaScriptCore.framework \
  Release/WebCore.framework \
  Release/WebGPU.framework \
  Release/WebInspectorUI.framework \
  Release/WebKit.framework \
  Release/WebKitLegacy.framework \
  Release/_WebKit_SwiftUI.framework \
  Release/libwebrtc.dylib \
  Release/libANGLE-shared.dylib \
  Release/ANGLEMetalLib.metallib \
  Release/com.apple.WebKit.WebContent.CaptivePortal.xpc \
  Release/com.apple.WebKit.WebContent.Development.xpc \
  Release/com.apple.WebKit.WebContent.EnhancedSecurity.xpc \
  Release/com.apple.WebKit.WebContent.xpc \
  Release/com.apple.WebKit.GPU.xpc \
  Release/com.apple.WebKit.Model.xpc \
  Release/com.apple.WebKit.Networking.xpc
printf '%s\n' "$stage/Release"
