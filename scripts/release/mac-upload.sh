#!/usr/bin/env bash
# Uploads the macOS release that `make release-mac` built (target/release-mac/<version>/) to skitchcraft.com/download,
# without building it again. `make release-mac` ends with it; run it alone with `make release-mac-upload`, for example
# when the upload was refused at the question or failed halfway.
#
#   YES=1          upload without asking
#
# It stops when the version cannot be published (scripts/release/check-version.mjs), when a file is missing, or when
# the release online changed since the build (latest.json would then hold old download links for the other systems).
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

BUCKET=skitchcraft-releases
MANIFEST_URL=https://skitchcraft.com/download/latest.json

version=$(node -p "require('./app/src-tauri/tauri.conf.json').version")
out=target/release-mac/$version

[ -f "$out/latest.json" ] || die "no build of $version in $out: run make release-mac"
for pattern in '*.dmg' '*.app.tar.gz' '*.app.tar.gz.sig'; do
  compgen -G "$out/macos/$pattern" >/dev/null || die "no $pattern in $out/macos: run make release-mac"
done
built=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$out/latest.json")
[ "$built" = "$version" ] || die "$out/latest.json is for $built, not $version: run make release-mac"

node scripts/release/check-version.mjs "$version" || die "$version cannot be published: not uploaded"

# latest.json copied the other systems' download links from the release online at build time: it must still be online.
if [ -f "$out/online-at-build" ]; then
  at_build=$(cat "$out/online-at-build")
  now=$(curl -fsS -H 'Cache-Control: no-cache' "$MANIFEST_URL" |
    node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version' 2>/dev/null || true)
  [ "$now" = "$at_build" ] ||
    die "the release online is ${now:-unreadable} now, ${at_build:-nothing} at build time: build again (make release-mac)"
fi

echo
echo "SkitchCraft $version in $out:"
ls -lh "$out/macos"
if [ "${YES:-}" != 1 ]; then
  read -rp "Upload $version to $BUCKET (testers and the in-app updater see it)? [y/N] " answer
  [ "$answer" = y ] || [ "$answer" = Y ] || { echo "Not uploaded. Upload later with: make release-mac-upload"; exit 0; }
fi

# Installers first, the manifest last (the updater must never see a manifest whose files are missing)
put() { (cd site && npx wrangler r2 object put "$BUCKET/$1" --file "../$2" --remote ${3:+--content-type "$3"}); }
for f in "$out"/macos/*; do put "$version/$(basename "$f")" "$f"; done
put "$version/latest.json" "$out/latest.json" application/json
put latest.json "$out/latest.json" application/json

echo
echo "SkitchCraft $version published: https://skitchcraft.com/download/macos"
