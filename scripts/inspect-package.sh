#!/usr/bin/env bash
# Reads a package NSH made and fails, printing the evidence, when the generated icon is not wired in.
set -euo pipefail

target=${1:?usage: inspect-package.sh <target> <outdir>}
out=${2:?usage: inspect-package.sh <target> <outdir>}
# A POSIX form of the path, so Git Bash's find takes $RUNNER_TEMP on Windows.
out=$(cd "$out" && pwd)
fail() { echo "inspect-package: $target: $*" >&2; exit 1; }
one() {
  local found
  found=$(find "$out" -maxdepth 2 -name "$1" | head -1)
  [ -n "$found" ] || { ls -la "$out" >&2; fail "no $1 in $out"; }
  echo "$found"
}

android() {
  local apk list d
  apk=$(one '*.apk')
  list=$(unzip -Z1 "$apk" | grep '^res/mipmap' | sort || true)
  echo "$list"
  for f in res/mipmap-anydpi-v26/ic_launcher.xml res/mipmap-anydpi-v26/ic_launcher_round.xml; do
    grep -qxF "$f" <<< "$list" || fail "$f is missing: NSH did not make an adaptive icon"
  done
  for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
    for f in ic_launcher_foreground ic_launcher_monochrome; do
      grep -qxF "res/mipmap-$d-v4/$f.png" <<< "$list" || fail "res/mipmap-$d-v4/$f.png is missing"
    done
  done
  # The legacy PNG is what a plain "icon" string makes; launchers draw it on a white circle.
  ! grep -qxF res/mipmap-xxxhdpi-v4/ic_launcher.png <<< "$list" || fail "the legacy ic_launcher.png is present"
}

ios() {
  local app
  app=$(one '*.app')
  ls "$app"
  [ -f "$app/Assets.car" ] || fail "no Assets.car"
  [ -f "$app/AppIcon60x60@2x.png" ] || fail "no AppIcon60x60@2x.png"
  plutil -p "$app/Info.plist" | grep -i icon || true
  plutil -p "$app/Info.plist" | grep -q '"CFBundleIconName" => "AppIcon"' || fail "Info.plist has no CFBundleIconName AppIcon"
}

macos() {
  local app icns
  app=$(one '*.app')
  icns="$app/Contents/Resources/AppIcon.icns"
  [ -f "$icns" ] || { ls -R "$app/Contents" >&2; fail "no Contents/Resources/AppIcon.icns"; }
  plutil -p "$app/Contents/Info.plist" | grep -q '"CFBundleIconFile" => "AppIcon"' || fail "Info.plist has no CFBundleIconFile AppIcon"
  sips -g pixelWidth -g hasAlpha "$icns"
  sips -g hasAlpha "$icns" | grep -q 'hasAlpha: yes' || fail "AppIcon.icns has no alpha: the squircle's transparency was lost"
}

windows() {
  find "$out" -maxdepth 2 -type f -exec ls -la {} +
  one '*.exe' > /dev/null
}

linux() {
  local tarball work desktop name icon image
  tarball=$(one '*.tar.gz')
  work=$(mktemp -d)
  tar -xzf "$tarball" -C "$work"
  image=$(find "$work" -name '*.AppImage' | head -1)
  if [ -n "$image" ]; then
    chmod +x "$image"
    (cd "$work" && "$image" --appimage-extract > /dev/null)
  fi
  desktop=$(find "$work" -name '*.desktop' | head -1)
  [ -n "$desktop" ] || { (cd "$work" && find . | sort) >&2; fail "no .desktop file"; }
  cat "$desktop"
  name=$(sed -n 's/^Icon=//p' "$desktop" | head -1)
  [ -n "$name" ] || fail "$(basename "$desktop") has no Icon="
  [[ $name != */* ]] || fail "Icon=$name is a path, not an icon name"
  icon=$(find "$work" -path "*/share/icons/hicolor/*/apps/$name.png" | head -1)
  if [ -n "$icon" ]; then
    echo "hicolor size directory: $(basename "$(dirname "$(dirname "$icon")")")"
  elif [ -f "$(dirname "$desktop")/$name.png" ]; then
    # NSH 0.8.1's tarball ships the icon beside the .desktop, named after the app id.
    icon="$(dirname "$desktop")/$name.png"
    echo "icon beside the .desktop: $(file -b "$icon")"
  elif [ -e "$(dirname "$desktop")/.DirIcon" ]; then
    echo "icon: the AppImage's .DirIcon"
  else
    (cd "$work" && find . | sort) >&2
    fail "no hicolor/*/apps/$name.png, no $name.png beside the .desktop and no .DirIcon"
  fi
}

web() {
  local index root href
  index=$(one index.html)
  root=$(dirname "$index")
  grep -o '<link[^>]*rel="\(icon\|apple-touch-icon\|manifest\)"[^>]*>' "$index" || true
  for rel in icon apple-touch-icon; do
    href=$(grep -o "<link[^>]*rel=\"$rel\"[^>]*>" "$index" | sed -n 's/.*href="\([^"]*\)".*/\1/p' | head -1 || true)
    [ -n "$href" ] || fail "index.html has no <link rel=\"$rel\">"
    [ -f "$root/$href" ] || fail "<link rel=\"$rel\"> points at $href, which is not in the build"
  done
  [ -f "$root/manifest.webmanifest" ] || fail "no manifest.webmanifest"
  cat "$root/manifest.webmanifest"
  echo
  for size in 192x192 512x512; do
    grep -q "\"sizes\": *\"$size\"" "$root/manifest.webmanifest" || fail "the manifest lists no $size icon"
  done
}

case $target in
  android) android ;;
  ios-simulator) ios ;;
  macos) macos ;;
  windows) windows ;;
  linux) linux ;;
  web) web ;;
  *) fail "unknown target (android ios-simulator macos windows linux web)" ;;
esac
echo "inspect-package: $target: the icon is in the package"
