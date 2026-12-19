#!/usr/bin/env bash
# Uploads a Mac App Store package (.pkg) to App Store Connect, as Apple's Transporter app does. `make
# release-mac-appstore` runs it after the build; `make release-mac-appstore-upload` runs it alone (docs/app-store.md).
#
#   $1 / PKG=path   the package (default: the last one `make release-mac-appstore` built)
#   YES=1           upload without asking
#
# The login is the notarization one that `make release-mac-setup` saves in the keychain: the Apple ID and its
# app-specific password (APPLE_ID and APPLE_PASSWORD win when set). The upload uses `xcrun altool` (Xcode or its
# command line tools). After it, the build shows in App Store Connect (TestFlight) once Apple has processed it.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || die "this uploads to App Store Connect: run it on a Mac"

pkg=${1:-${PKG:-}}
if [ -z "$pkg" ]; then
  # the last package built: highest version, then highest build number (no folder: none, and the message below)
  pkg=$({ find target/release-appstore -name 'SkitchCraft-*.pkg' 2>/dev/null || true; } |
    sed -n 's|^\(.*/SkitchCraft-\([0-9.]*\)-\([0-9]*\)\.pkg\)$|\2.\3 \1|p' | sort -t. -k1,1n -k2,2n -k3,3n -k4,4n |
    tail -1 | cut -d' ' -f2-)
  [ -n "$pkg" ] || die "no package in target/release-appstore: run make release-mac-appstore first"
fi
[ -f "$pkg" ] || die "no package at $pkg"

KC_NOTARY=skitchcraft-notarization
APPLE_ID=${APPLE_ID:-$(security find-generic-password -s "$KC_NOTARY" 2>/dev/null |
  sed -n 's/^ *"acct"<blob>="\(.*\)"$/\1/p')}
APPLE_PASSWORD=${APPLE_PASSWORD:-$(security find-generic-password -s "$KC_NOTARY" -w 2>/dev/null || true)}
[ -n "$APPLE_ID" ] && [ -n "$APPLE_PASSWORD" ] ||
  die "no Apple ID login: run make release-mac-setup, or set APPLE_ID and APPLE_PASSWORD (an app-specific password)"
export APPLE_PASSWORD

if [ "${YES:-}" != 1 ]; then
  read -rp "Upload $pkg to App Store Connect as $APPLE_ID? [y/N] " answer
  [[ "$answer" =~ ^[Yy] ]] || { echo "Not uploaded. Later: make release-mac-appstore-upload"; exit 0; }
fi

# @env: keeps the password out of the process list
xcrun altool --upload-app --type macos --file "$pkg" --username "$APPLE_ID" --password @env:APPLE_PASSWORD

echo
echo "Uploaded $pkg. Apple processes it (often 10-30 minutes), then it shows in App Store Connect, TestFlight."
