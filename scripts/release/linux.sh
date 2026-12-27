#!/usr/bin/env bash
# Builds the Linux release (.AppImage, .deb, .rpm, Flatpak) and publishes it to skitchcraft.com/download, as the
# Release workflow does (.github/workflows/release.yml), without GitHub Actions. Run it with `make release-linux`, on
# Linux or on a Mac with Docker, after `make release-linux-setup` once (the build is scripts/release/linux-build.sh).
# One processor per run: x86_64, or ARM64 (aarch64), a release system of its own (linux-arm64) that joins the release
# online like the others.
#
#   ARCH=aarch64   the processor: x86_64 or aarch64 (default: this computer's on Linux, x86_64 in Docker)
#   KEY=path       updater private key (default ~/.tauri/skitchcraft.key); its password is read from
#                  TAURI_SIGNING_PRIVATE_KEY_PASSWORD, on a Mac from the keychain (make release-mac-setup), or asked
#   NOTES=path     release notes shown in the update window (default: the body of the local tag v<version>)
#   PUBLISH=0      build and stop before uploading (any version; otherwise a version is published only once and must
#                  be newer than the release online: make version makes the next one)
#   FLATPAK=0      no Flatpak
#   YES=1          upload without asking
#   CHECK=1        only check that the tools and the key are there, build nothing (make release-all starts with it)
#
# The upload is scripts/release/upload.sh: `make release-linux-upload` runs it alone, without building again.
#
# Only Linux, one processor, is built. The new latest.json keeps the previous release's download links of the other
# systems, but the in-app updater of those systems sees no update until a release for them is published. When the
# release online is this version without this system (built by make release-mac, make release-windows or make
# release-linux for the other processor), it joins it.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }
# shellcheck source=scripts/release/linux-arch.sh
. scripts/release/linux-arch.sh

MANIFEST_URL=https://skitchcraft.com/download/latest.json
KEY=${KEY:-$HOME/.tauri/skitchcraft.key}
PUBLISH=${PUBLISH:-1}

[ -f "$KEY" ] || die "no updater key at $KEY (docs/beta.md, step 2; or set KEY=path)"
[ "${CHECK:-0}" != 1 ] || exec scripts/release/linux-build.sh # it reads CHECK too

conf=app/src-tauri/tauri.conf.json
version=$(node -p "require('./$conf').version")
pubkey=$(node -p "require('./$conf').plugins?.updater?.pubkey ?? ''")
[ -n "$pubkey" ] || die "plugins.updater.pubkey is empty in $conf"
cargo_version=$(sed -n '/^\[workspace.package\]/,/^\[/s/^version = "\(.*\)"/\1/p' Cargo.toml)
npm_version=$(node -p "require('./app/package.json').version")
[ "$cargo_version" = "$version" ] && [ "$npm_version" = "$version" ] ||
  die "versions differ: $conf $version, Cargo.toml $cargo_version, app/package.json $npm_version"

# A version is published only once (scripts/release/check-version.mjs), but this system may join the release online
# when it has no build for it yet: checked now, to fail before the build, and again just before uploading.
if [ "$PUBLISH" = 1 ]; then
  node scripts/release/check-version.mjs "$version" "$system" || die "$version cannot be published (make version makes a new one; PUBLISH=0 builds without publishing)"
fi

[ -z "$(git status --porcelain)" ] || warn "the working tree has uncommitted changes: they go into the build"
branch=$(git branch --show-current)
[ "$branch" = main ] || warn "building from branch '$branch', not main"

out=target/release-$system/$version
work=target/release-$system/work
rm -rf "$out" "$work" && mkdir -p "$out" "$work"

# Release notes
notes_file=$work/notes.txt
: > "$notes_file"
if [ -n "${NOTES:-}" ]; then
  cp "$NOTES" "$notes_file"
elif git rev-parse -q --verify "refs/tags/v$version" >/dev/null; then
  git tag -l --format='%(contents:body)' "v$version" > "$notes_file"
fi
[ -s "$notes_file" ] || warn "no release notes (NOTES=path, or a local tag v$version with a message): the update window shows none"

# Updater signing
export TAURI_SIGNING_PRIVATE_KEY
TAURI_SIGNING_PRIVATE_KEY=$(cat "$KEY")
if [ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" ]; then
  # On a Mac, the password saved by scripts/release/mac-setup.sh (keychain item shared with scripts/release/mac.sh)
  if ! { [ "$(uname -s)" = Darwin ] && TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(security find-generic-password -s skitchcraft-updater-key -w 2>/dev/null); }; then
    read -rsp "Password of $KEY (empty if none): " TAURI_SIGNING_PRIVATE_KEY_PASSWORD; echo
  fi
fi
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD

# Build
OUT=$out/$system scripts/release/linux-build.sh
[ -f "$(ls "$out/$system"/*.AppImage 2>/dev/null | head -1).sig" ] || die "the AppImage is not signed for the updater"

# Manifest, keeping the other systems' download links of the release online now
previous=$work/previous.json
code=$(curl -sS -o "$previous" -w '%{http_code}' -H 'Cache-Control: no-cache' "$MANIFEST_URL" || true)
case $code in
  200) previous_version=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$previous") ;;
  404) previous_version= ;;
  *) [ "$PUBLISH" != 1 ] || die "cannot read $MANIFEST_URL (HTTP ${code:-error}): its download links must be kept"
     warn "cannot read $MANIFEST_URL: latest.json lists Linux $ARCH only"; previous_version= ;;
esac
node scripts/release/manifest.mjs "$out/$system" "$version" "$notes_file" ${previous_version:+"$previous"} > "$out/latest.json"
# the notes in every language, uploaded apart from the manifest (scripts/release/notes-i18n.mjs)
node scripts/release/notes-i18n.mjs json "$notes_file" "$version" > "$out/notes.json"
node -e 'const m = require(process.argv[1]); if (!m.platforms[`linux-${process.argv[2]}`]) process.exit(1)' "./$out/latest.json" "$ARCH" ||
  die "the update bundle is not signed: latest.json has no linux-$ARCH entry"

echo
if [ "$previous_version" = "$version" ]; then
  echo "Online now: $version without $system: this build joins it (latest.json keeps its other systems)"
else
  echo "Online now: ${previous_version:-nothing}"
fi
# scripts/release/upload.sh refuses to upload this latest.json once the release online changed (version and date).
if [ -n "$previous_version" ]; then node -p 'const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); `${m.version} ${m.pub_date}`' "$previous"; else echo; fi > "$out/online-at-build"
rm -rf "$work"

[ "$PUBLISH" = 1 ] || { echo "PUBLISH=0: not uploaded (upload later with ARCH=$ARCH make release-linux-upload)."; exit 0; }
scripts/release/upload.sh "$system"
