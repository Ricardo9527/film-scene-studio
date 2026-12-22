#!/bin/bash
# Usage: bash embed-webkit.sh <verified WebKit Release directory> <assembled .app>
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 <WebKit Release directory> <assembled .app>" >&2; exit 2; }
release="$(cd "$1" && pwd -P)"
app="$(cd "$2" && pwd -P)"
contents="$app/Contents"
[[ "$app" == *.app && -f "$contents/MacOS/FilmScene" && -f "$contents/Info.plist" ]]
services=(com.apple.WebKit.{GPU,Model,Networking,WebContent,WebContent.CaptivePortal,WebContent.Development,WebContent.EnhancedSecurity}.xpc)
libraries=(JavaScriptCore.framework WebCore.framework WebGPU.framework WebInspectorUI.framework WebKit.framework WebKitLegacy.framework _WebKit_SwiftUI.framework libANGLE-shared.dylib libwebrtc.dylib)
for item in "${libraries[@]}" "${services[@]}"; do
    [[ -e "$release/$item" ]] || { echo "Missing WebKit component: $item" >&2; exit 1; }
done
# Host and helper both search relative to their own executable. The unmodified
# WebKit helper binaries expect frameworks beside their enclosing .xpc bundle.
/usr/bin/otool -l "$contents/MacOS/FilmScene" | awk '
    $2 == "DYLD_FRAMEWORK_PATH=@executable_path/../Frameworks" { framework = 1 }
    $2 == "DYLD_LIBRARY_PATH=@executable_path/../Frameworks" { library = 1 }
    END { exit !(framework && library) }
' || { echo "FilmScene missing embedded WebKit loader paths" >&2; exit 1; }
stage="$(mktemp -d "${TMPDIR:-/tmp}/film-scene-webkit.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/Frameworks" "$stage/XPCServices" "$contents/Frameworks" "$contents/XPCServices"
for item in "${libraries[@]}"; do
    /usr/bin/ditto "$release/$item" "$stage/Frameworks/$item"
    ln -s "../Frameworks/$item" "$stage/XPCServices/$item"
done
for service in "${services[@]}"; do
    /usr/bin/ditto "$release/$service" "$stage/XPCServices/$service"
    # The build tree points outside its framework bundle to sibling XPC services.
    # In an application LaunchServices discovers the services in Contents/XPCServices.
    link="$stage/Frameworks/WebKit.framework/Versions/A/XPCServices/$service"
    [[ -L "$link" && "$(readlink "$link")" == "../../../../$service" ]]
    unlink "$link"
done
rmdir "$stage/Frameworks/WebKit.framework/Versions/A/XPCServices"
# The archived inspector resources and relocated framework require fresh seals.
# Both frameworks carry no entitlements. Preserve every original XPC signature.
for framework in WebInspectorUI.framework WebKit.framework; do
    /usr/bin/codesign --force --sign - "$stage/Frameworks/$framework"
done
# Synchronize individual runtime components. Other embedded dependencies may coexist.
for item in "${libraries[@]}"; do
    if [[ -d "$stage/Frameworks/$item" ]]; then
        /usr/bin/rsync -aE --delete "$stage/Frameworks/$item/" "$contents/Frameworks/$item/"
    else
        /usr/bin/rsync -aE "$stage/Frameworks/$item" "$contents/Frameworks/"
    fi
    /usr/bin/rsync -aE "$stage/XPCServices/$item" "$contents/XPCServices/"
done
for service in "${services[@]}"; do
    /usr/bin/rsync -aE --delete "$stage/XPCServices/$service/" "$contents/XPCServices/$service/"
done
/usr/bin/ditto "$release/ANGLEMetalLib.metallib" "$contents/Resources/ANGLEMetalLib.metallib"
/usr/bin/plutil -replace LSMinimumSystemVersion -string 27.0 "$contents/Info.plist"
/usr/bin/codesign --force --sign - "$app"
/usr/bin/codesign --verify --strict --deep "$app"
