#!/usr/bin/env bash
# Publishes the release notes of a version in every language (notes/<version>.json in the bucket), apart from its
# release: to translate or fix the notes of a version already online, old ones included. The app's update window and
# Help ▸ Release Notes read them through skitchcraft.com/download/releases.json (cached 5 minutes). Run it with
# `make release-notes-upload`, after `TRANSLATE=1 make release-notes` (with V=<version> for an older version):
#
#   make release-notes-upload           the app's version
#   make release-notes-upload V=0.1.3   another version
#   YES=1                               upload without asking
#
# It sends target/release-notes/v<version>.md (the English, which replaces the notes of latest.json in releases.json)
# and the translations of target/release-notes/v<version>/<code>.md, as edited.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

BUCKET=skitchcraft-releases
version=${V:-$(node -p "require('./app/src-tauri/tauri.conf.json').version")}
version=${version#v}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "$version is not a version like 1.2.3"
out=target/release-notes/v$version.md
[ -s "$out" ] || die "no notes of $version in $out: run V=$version TRANSLATE=1 make release-notes"

json=target/release-notes/v$version.json
node scripts/release/notes-i18n.mjs join "$out" "target/release-notes/v$version" > "target/release-notes/v$version.all.md"
node scripts/release/notes-i18n.mjs json "target/release-notes/v$version.all.md" "$version" > "$json"
langs=$(node -p 'Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).notes).join(" ")' "$json")
[ -n "$langs" ] || die "the notes of $version are empty"

echo "Notes of $version in: $langs"
echo
cat "$out"
echo
if [ "${YES:-}" != 1 ]; then
  read -rp "Upload them to $BUCKET as notes/$version.json (the app shows them within minutes)? [y/N] " answer
  [ "$answer" = y ] || [ "$answer" = Y ] || { echo "Not uploaded."; exit 0; }
fi
(cd site && npx wrangler r2 object put "$BUCKET/notes/$version.json" --file "../$json" --remote --content-type application/json)
echo "Published: https://skitchcraft.com/download/releases.json"
