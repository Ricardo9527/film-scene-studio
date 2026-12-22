#!/bin/bash
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd -P)"
# Reject retired product selectors before touching the output or its archive.
if [[ "${FILM_SCENE_VARIANT:-studio}" != studio ]]; then
  echo '仅支持构建 Film Scene Studio。请移除 FILM_SCENE_VARIANT。' >&2
  exit 1
fi
out="${FILM_SCENE_OUT:-$src/Build/Film Scene Studio.app}"
for entry in "$out" "$out/Contents" "$out/Contents/"{MacOS,Resources} "$out/Contents/Resources/"{Unified,Web,MCP}; do
  if [[ -L "$entry" ]]; then
    echo "输出位置是符号链接，已保护原包。请使用独立的 FILM_SCENE_OUT。$entry" >&2
    exit 1
  fi
done
# Use bundled WebKit on supported Macs, otherwise use the system engine.
arch="$(uname -m)"
macos="$(/usr/bin/sw_vers -productVersion)"
engine="${FILM_SCENE_WEBKIT:-auto}"
supported=false
if [[ "$arch" == arm64 && "${macos%%.*}" -ge 27 ]]; then supported=true; fi
if [[ "$engine" == auto ]]; then
  if "$supported"; then engine=bundled; else engine=system; fi
fi
case "$engine" in
  bundled)
    if ! "$supported"; then echo '内嵌 WebKit 需要 Apple 芯片与 macOS 27 或更高版本。' >&2; exit 1; fi
    webkit_stage="$(mktemp -d "${TMPDIR:-/tmp}/film-scene-webkit-build.XXXXXXXX")"
    trap 'rm -rf "$webkit_stage"' EXIT
    webkit_release="$(bash "$src/ThirdParty/webkit/prepare-webkit.sh" "$src/Build/.webkit" "$webkit_stage")"
    link_webkit=(-Xlinker -dyld_env -Xlinker 'DYLD_FRAMEWORK_PATH=@executable_path/../Frameworks'
                 -Xlinker -dyld_env -Xlinker 'DYLD_LIBRARY_PATH=@executable_path/../Frameworks') ;;
  system)
    if [[ -d "$out/Contents/Frameworks/WebKit.framework" ]]; then
      echo '该输出已内嵌 WebKit。请为系统引擎构建指定新的 FILM_SCENE_OUT 目录，保留原包。' >&2
      exit 1
    fi ;;
  *) echo "未知的 FILM_SCENE_WEBKIT：$engine" >&2; exit 1 ;;
esac
# Keep one searchable app and archive the outgoing release before replacing it.
if [[ -z "${FILM_SCENE_OUT:-}" && -f "$out/Contents/Info.plist" ]]; then
  previous_version="$(/usr/bin/plutil -extract CFBundleShortVersionString raw "$out/Contents/Info.plist")"
  incoming_version="$(/usr/bin/plutil -extract CFBundleShortVersionString raw "$src/Info.plist")"
  if [[ "$previous_version" != "$incoming_version" ]]; then
    archive_dir="$src/Build/Archives"
    backup="$archive_dir/Film-Scene-Mac-$previous_version.zip"
    if [[ ! -f "$backup" ]]; then
      mkdir -p "$archive_dir"
      tmp_archive="$(mktemp -d "$archive_dir/.archive.XXXXXX")"
      (trap 'rm -f "$tmp_archive/previous.zip"; rmdir "$tmp_archive"' EXIT
       /usr/bin/ditto -c -k --keepParent "$out" "$tmp_archive/previous.zip"
       /usr/bin/unzip -tq "$tmp_archive/previous.zip" >/dev/null
       mv "$tmp_archive/previous.zip" "$backup")
    fi
  fi
fi
mkdir -p "$out/Contents/MacOS" "$out/Contents/Resources"
bash "$src/ThirdParty/spz/build.sh" "$out/Contents/MacOS/FilmSceneSPZ"
mkdir -p "$out/Contents/Resources/Licenses"
cp "$src/ThirdParty/spz/LICENSE" "$out/Contents/Resources/Licenses/spz.txt"
cp "$src/ThirdParty/spz/LICENSE-zstd" "$out/Contents/Resources/Licenses/zstd.txt"
# Include Studio and the shared document, account and media code. The legacy
# window, Chisel server and viewport controller stay out of the application.
sources=(
  "$src/Mac/"{App,AppStore,Studio*,Unified*,Viewport,MCPService}.swift
  "$src/Mac/"{Atlas*,Credit*,Usage*,SettingsView,ProjectDirectoryView,Seedream*}.swift
  "$src/Mac/"{Models,ProjectArchive,ProjectStorage,ReferenceFrames,SceneHierarchy,SceneZIP}.swift
  "$src/Mac/"{Blockout*,ChiselArchive,ChiselAtlas*,ChiselMCPValue,Generation,LinearDepth,SinglePhoto,Splats,VideoExport}.swift
)
xcrun swiftc -D STUDIO_APP -j "$(sysctl -n hw.logicalcpu)" -parse-as-library -O -module-cache-path "$src/Build/module-cache" -target "${arch}-apple-macos14.0" -lsqlite3 \
  ${link_webkit[@]+"${link_webkit[@]}"} "${sources[@]}" -o "$out/Contents/MacOS/FilmScene"
cp "$src/Info.plist" "$out/Contents/Info.plist"
cp "$src/Assets/AppIcon.icns" "$out/Contents/Resources/AppIcon.icns"

# Refresh only the generated resource directories. A reused output must not
# retain old HTML entry points, MCP modules or unrelated web assets.
(
  stage="$(mktemp -d "$src/Build/.resources.XXXXXX")"
  trap 'rm -rf "$stage"' EXIT
  unified="$src/../统一工作区"
  dest="$stage/Unified"
  FILM_SCENE_VARIANT=studio FILM_SCENE_WORKSPACE_OUT="$dest" node "$unified/work/build.mjs" "${FS_DEPS:-$unified}"
  cp "$unified/tests/host/"{projects,interaction,placement,quotes,documents,atmosphere,editflow,viewport}.js "$dest/"

  shared="$stage/Web"
  mkdir -p "$shared/ChiselOriginal/assets" "$shared/vendor"
  cp "$src/Web/ChiselOriginal/assets/"{agent-groups,*-schema}.mjs "$shared/ChiselOriginal/assets/"
  cp "$src/Web/vendor/"{three.core.js,LICENSE} "$shared/vendor/"

  mkdir -p "$stage/MCP"
  cp "$src/MCP/"{server,alignment,alignment-preview,blockout-review,blockout-guidance,blockout-metrics,blockout-visual,blockout-png,studio*}.mjs "$src/MCP/chisel-original.json" "$stage/MCP/"
  printf '%s\n' studio > "$stage/MCP/variant"
  /usr/bin/rsync -a --exclude=.DS_Store "$src/MCP/skills/" "$stage/MCP/skills/"
  for name in Unified Web MCP; do
    /usr/bin/rsync -a --delete "$stage/$name/" "$out/Contents/Resources/$name/"
  done
)
if [[ "$engine" == bundled ]]; then
  mkdir -p "$out/Contents/Resources/Licenses/WebKit"
  cp "$src/ThirdParty/webkit/"{NOTICE.md,LICENSE-ANGLE,LICENSE-LGPL,LICENSE-WebRTC} "$out/Contents/Resources/Licenses/WebKit/"
  bash "$src/ThirdParty/webkit/embed-webkit.sh" "$webkit_release" "$out"
else
  /usr/bin/codesign --force --sign - "$out"
  /usr/bin/codesign --verify --strict "$out"
fi
if [[ -z "${FILM_SCENE_OUT:-}" ]]; then
  package="$(mktemp -d "$src/Build/.package.XXXXXX")"
  (trap 'rmdir "$package" 2>/dev/null || true' EXIT
   /usr/bin/ditto -c -k --keepParent "$out" "$package/Film-Scene-Mac.zip"
   mv -f "$package/Film-Scene-Mac.zip" "$src/Build/Film-Scene-Mac.zip")
fi
echo "$out"
