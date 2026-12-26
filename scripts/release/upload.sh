#!/usr/bin/env bash
# Uploads a release that `make release-mac`, `make release-windows` or `make release-linux` built
# (target/release-<system>/<version>/) to skitchcraft.com/download, without building it again. Those targets end with
# it; run it alone with `make release-mac-upload`, `make release-windows-upload` or `make release-linux-upload`, for
# example when the upload was refused at the question or failed halfway.
#
#   scripts/release/upload.sh mac|windows|linux|linux-arm64
#   (`linux` follows ARCH as make release-linux does: linux-arm64 for aarch64)
#   YES=1          upload without asking
#
# It stops when the version cannot be published (scripts/release/check-version.mjs), when a file is missing, or when
# the release online changed since the build (latest.json would then hold old download links for the other systems).
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

BUCKET=skitchcraft-releases
MANIFEST_URL=https://skitchcraft.com/download/latest.json

system=${1:-}
if [ "$system" = linux ]; then
  # shellcheck source=scripts/release/linux-arch.sh
  . scripts/release/linux-arch.sh # sets system: linux or linux-arm64
fi
case $system in
  mac) dir=macos; files=('*.dmg' '*.app.tar.gz' '*.app.tar.gz.sig') ;;
  windows) dir=windows; files=('*-setup.exe' '*-setup.exe.sig' 'ffmpeg-*-source.tar') ;;
  # the Flatpak is optional (FLATPAK=0)
  linux|linux-arm64) dir=$system; files=('*.AppImage' '*.AppImage.sig' '*.deb' '*.rpm') ;;
  *) die "usage: $0 mac|windows|linux|linux-arm64" ;;
esac

version=$(node -p "require('./app/src-tauri/tauri.conf.json').version")
out=target/release-$system/$version

[ -f "$out/latest.json" ] || die "no build of $version in $out: run make release-$system"
for pattern in "${files[@]}"; do
  compgen -G "$out/$dir/$pattern" >/dev/null || die "no $pattern in $out/$dir: run make release-$system"
done
built=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$out/latest.json")
[ "$built" = "$version" ] || die "$out/latest.json is for $built, not $version: run make release-$system"

node scripts/release/check-version.mjs "$version" "$dir" || die "$version cannot be published: not uploaded"

# latest.json copied the other systems' entries from the release online at build time: it must still be online, unchanged.
if [ -f "$out/online-at-build" ]; then
  at_build=$(cat "$out/online-at-build")
  now=$(curl -fsS -H 'Cache-Control: no-cache' "$MANIFEST_URL" |
    node -p 'const m = JSON.parse(require("fs").readFileSync(0, "utf8")); `${m.version} ${m.pub_date}`' 2>/dev/null || true)
  [ "$now" = "$at_build" ] ||
    die "the release online is ${now:-unreadable} now, ${at_build:-nothing} at build time: build again (make release-$system)"
fi

echo
echo "SkitchCraft $version in $out:"
ls -lh "$out/$dir"
if [ "${YES:-}" != 1 ]; then
  read -rp "Upload $version to $BUCKET (testers and the in-app updater see it)? [y/N] " answer
  [ "$answer" = y ] || [ "$answer" = Y ] || { echo "Not uploaded. Upload later with: make release-$system-upload"; exit 0; }
fi

# Installers first, the manifest last (the updater must never see a manifest whose files are missing). The notes in
# every language before the manifest, so the update window has them; a build without notes keeps those online.
put() { (cd site && npx wrangler r2 object put "$BUCKET/$1" --file "../$2" --remote ${3:+--content-type "$3"}); }
for f in "$out/$dir"/*; do put "$version/$(basename "$f")" "$f"; done
if [ -f "$out/notes.json" ] && node -e 'process.exit(Object.keys(require(process.argv[1]).notes).length ? 0 : 1)' "$(pwd)/$out/notes.json"; then
  put "notes/$version.json" "$out/notes.json" application/json
fi
put "$version/latest.json" "$out/latest.json" application/json
put latest.json "$out/latest.json" application/json

echo
echo "SkitchCraft $version published: https://skitchcraft.com/download/$dir"
