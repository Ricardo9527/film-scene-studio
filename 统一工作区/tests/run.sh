#!/bin/bash
set -eu
root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root"/tests
: "${FS_DEPS:=$root}"
export FS_DEPS
out="${TMPDIR:-/private/tmp}/fs-check-$(date +%s)-$$"
mkdir -p "$out"
echo "Logs: $out"
if test -d "$FS_DEPS/node_modules/jsdom";then export JSDOM="$FS_DEPS/node_modules/jsdom";fi
if test -d "$FS_DEPS/node_modules/sharp";then export SHARP="$FS_DEPS/node_modules/sharp";fi
for test in automatic-saving project-switch bridge-transfer workspace-pack save-consistency white-selection viewport atlas-render auto-placement transactions media motion motion-handles motion-visuals transport playback-roundtrip scene-handles motion-player motion-encode model-integration model-clipboard model-archive model-shapes model-formats model-drawing model-scatter shape-geometry modifiers construction-fields construction-panel frustums scrub reference-list camera-actions camera-inspector cloud-visibility cloud-pip cloud-render cloud-resources cloud-switch native-baseline;do
  (if node "$test.mjs" "$FS_DEPS/node_modules" > "$out/$test.log" 2>&1; then echo "ok $test" ;else echo "FAIL $test";touch "$out/$test.failed";fi) &
done
wait
node region-native.mjs --check >"$out/region-native.log" 2>&1 || touch "$out/region-native.failed"
node ply.mjs "$FS_DEPS" "$out" >"$out/ply.log" 2>&1 || touch "$out/ply.failed"
for log in "$out"/*.log;do printf '\n%s\n' "$log";tail -5 "$log"|cut -c1-200; done
if find "$out" -name '*.failed'|grep -q .;then exit 1;fi
