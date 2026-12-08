#!/usr/bin/env bash
# Builds the macOS release on this Mac and publishes it to skitchcraft.com/download, as the Release workflow does
# (.github/workflows/release.yml), without GitHub Actions. Run it with `make release-mac`.
#
#   KEY=path       updater private key (default ~/.tauri/skitchcraft.key); its password is asked, or read from
#                  TAURI_SIGNING_PRIVATE_KEY_PASSWORD
#   NOTES=path     release notes shown in the update window (default: the body of the local tag v<version>)
#   PUBLISH=0      build and stop before uploading (any version; otherwise a version is published only once and must
#                  be newer than the release online: make version makes the next one)
#   YES=1          upload without asking
#
# The upload is scripts/release/upload.sh: `make release-mac-upload` runs it alone, without building again.
#
# Apple signing and notarization need nothing after `make release-mac-setup`: the signing identity is the Developer ID
# Application certificate of the keychain, the team ID comes from it, and the Apple ID, its app-specific password and
# the updater key password are read from the login keychain. APPLE_SIGNING_IDENTITY, APPLE_ID, APPLE_PASSWORD,
# APPLE_TEAM_ID and TAURI_SIGNING_PRIVATE_KEY_PASSWORD, when set, win. Without a certificate the app is signed ad hoc
# and macOS blocks downloaded copies (docs/beta.md).
#
# Only macOS is built. The new latest.json keeps the previous release's Windows and Linux download links, but the
# in-app updater of those systems sees no update until a release for them is published. When the release online is
# this version without macOS (built by make release-windows), macOS joins it, and latest.json keeps everything.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

MANIFEST_URL=https://skitchcraft.com/download/latest.json
KEY=${KEY:-$HOME/.tauri/skitchcraft.key}
PUBLISH=${PUBLISH:-1}

[ "$(uname -s)" = Darwin ] || die "this builds the macOS release: run it on a Mac"
[ -f "$KEY" ] || die "no updater key at $KEY (docs/beta.md, step 2; or set KEY=path)"

conf=app/src-tauri/tauri.conf.json
version=$(node -p "require('./$conf').version")
pubkey=$(node -p "require('./$conf').plugins?.updater?.pubkey ?? ''")
[ -n "$pubkey" ] || die "plugins.updater.pubkey is empty in $conf"
cargo_version=$(sed -n '/^\[workspace.package\]/,/^\[/s/^version = "\(.*\)"/\1/p' Cargo.toml)
npm_version=$(node -p "require('./app/package.json').version")
[ "$cargo_version" = "$version" ] && [ "$npm_version" = "$version" ] ||
  die "versions differ: $conf $version, Cargo.toml $cargo_version, app/package.json $npm_version"

# A version is published only once (scripts/release/check-version.mjs), but macos may join the release online when it
# has no macos build yet: checked now, to fail before the build, and again just before uploading.
if [ "$PUBLISH" = 1 ]; then
  node scripts/release/check-version.mjs "$version" macos || die "$version cannot be published (make version makes a new one; PUBLISH=0 builds without publishing)"
fi

[ -z "$(git status --porcelain)" ] || warn "the working tree has uncommitted changes: they go into the build"
branch=$(git branch --show-current)
[ "$branch" = main ] || warn "building from branch '$branch', not main"

# Release notes
notes_file=$(mktemp)
trap 'rm -f "$notes_file" "${config:-}" "${previous:-}"' EXIT
if [ -n "${NOTES:-}" ]; then
  cp "$NOTES" "$notes_file"
elif git rev-parse -q --verify "refs/tags/v$version" >/dev/null; then
  git tag -l --format='%(contents:body)' "v$version" > "$notes_file"
fi
[ -s "$notes_file" ] || warn "no release notes (NOTES=path, or a local tag v$version with a message): the update window shows none"

# Keychain items written by scripts/release/mac-setup.sh
KC_NOTARY=skitchcraft-notarization
KC_UPDATER=skitchcraft-updater-key
keychain_password() { security find-generic-password -s "$1" -w 2>/dev/null; }
keychain_account() { security find-generic-password -s "$1" 2>/dev/null | sed -n 's/^ *"acct"<blob>="\(.*\)"$/\1/p'; }

# Signing
export TAURI_SIGNING_PRIVATE_KEY
TAURI_SIGNING_PRIVATE_KEY=$(cat "$KEY")
if [ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" ]; then
  if ! TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(keychain_password "$KC_UPDATER"); then
    read -rsp "Password of $KEY (empty if none; make release-mac-setup saves it): " TAURI_SIGNING_PRIVATE_KEY_PASSWORD; echo
  fi
fi
# The Tauri CLI treats an empty variable as a value: export the password only when there is one.
if [ -n "$TAURI_SIGNING_PRIVATE_KEY_PASSWORD" ]; then export TAURI_SIGNING_PRIVATE_KEY_PASSWORD; else unset TAURI_SIGNING_PRIVATE_KEY_PASSWORD; fi

APPLE_SIGNING_IDENTITY=${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning |
  sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)}
config=$(mktemp)
if [ -n "$APPLE_SIGNING_IDENTITY" ]; then
  export APPLE_SIGNING_IDENTITY
  echo "Signing as: $APPLE_SIGNING_IDENTITY"
  # "Developer ID Application: Name (TEAMID)"
  APPLE_TEAM_ID=${APPLE_TEAM_ID:-$(sed -n 's/.*(\([A-Z0-9]*\))$/\1/p' <<<"$APPLE_SIGNING_IDENTITY")}
  APPLE_ID=${APPLE_ID:-$(keychain_account "$KC_NOTARY")}
  APPLE_PASSWORD=${APPLE_PASSWORD:-$(keychain_password "$KC_NOTARY" || true)}
  if [ -n "$APPLE_ID" ] && [ -n "$APPLE_PASSWORD" ] && [ -n "$APPLE_TEAM_ID" ]; then
    export APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID
    echo "Notarizing as: $APPLE_ID (team $APPLE_TEAM_ID). A new Apple account's first notarization can take hours."
  else
    # The Tauri CLI fails on a partial set: give it none.
    unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID
    warn "no notarization login (run make release-mac-setup): signed but not notarized"
  fi
  echo '{"bundle":{"createUpdaterArtifacts":true}}' > "$config"
else
  warn "no APPLE_SIGNING_IDENTITY: the app is signed ad hoc, macOS blocks downloaded copies (docs/beta.md)"
  echo '{"bundle":{"createUpdaterArtifacts":true,"macOS":{"signingIdentity":"-"}}}' > "$config"
fi

# Build
rustup target add aarch64-apple-darwin x86_64-apple-darwin
(cd app && npm run tauri -- build --target universal-apple-darwin --bundles app,dmg --config "$config")
bundle=target/universal-apple-darwin/release/bundle

# Every library must come with macOS or with the app: a Homebrew one (/opt/homebrew, /usr/local) crashes the signed
# app at launch, and testers do not have it anyway.
foreign=$(otool -L "$bundle"/macos/SkitchCraft.app/Contents/MacOS/* | grep -E '^[[:space:]]' | awk '{print $1}' |
  grep -vE '^(/System/|/usr/lib/|@rpath/|@executable_path/|@loader_path/)' | sort -u || true)
[ -z "$foreign" ] || die "the app links libraries that are not part of macOS (build them in, e.g. a 'static' feature):
$foreign"

out=target/release-mac/$version
rm -rf "$out" && mkdir -p "$out/macos"
cp "$bundle"/dmg/*.dmg "$bundle"/macos/*.app.tar.gz "$bundle"/macos/*.app.tar.gz.sig "$out/macos/"

# Manifest, keeping the other systems' download links of the release online now
previous=$(mktemp)
code=$(curl -sS -o "$previous" -w '%{http_code}' -H 'Cache-Control: no-cache' "$MANIFEST_URL" || true)
case $code in
  200) previous_version=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$previous") ;;
  404) : > "$previous"; previous_version= ;;
  *) [ "$PUBLISH" != 1 ] || die "cannot read $MANIFEST_URL (HTTP ${code:-error}): its download links must be kept"
     warn "cannot read $MANIFEST_URL: latest.json lists macOS only"; : > "$previous"; previous_version= ;;
esac
node scripts/release/manifest.mjs "$out/macos" "$version" "$notes_file" ${previous_version:+"$previous"} > "$out/latest.json"
# the notes in every language, uploaded apart from the manifest (scripts/release/notes-i18n.mjs)
node scripts/release/notes-i18n.mjs json "$notes_file" "$version" > "$out/notes.json"
node -e 'const m = require(process.argv[1]); if (!m.platforms["darwin-aarch64"]) process.exit(1)' "$PWD/$out/latest.json" ||
  die "the update bundle is not signed: latest.json has no macOS entry"

echo
echo "Built SkitchCraft $version in $out:"
ls -lh "$out/macos"
if [ "$previous_version" = "$version" ]; then
  echo "Online now: $version without macos: this build joins it (latest.json keeps its other systems)"
else
  echo "Online now: ${previous_version:-nothing}"
fi
# scripts/release/upload.sh refuses to upload this latest.json once the release online changed (version and date).
if [ -n "$previous_version" ]; then node -p 'const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); `${m.version} ${m.pub_date}`' "$previous"; else echo; fi > "$out/online-at-build"

[ "$PUBLISH" = 1 ] || { echo "PUBLISH=0: not uploaded (upload later with make release-mac-upload)."; exit 0; }
scripts/release/upload.sh mac
