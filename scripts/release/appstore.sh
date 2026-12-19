#!/usr/bin/env bash
# Builds the Mac App Store package (.pkg) on this Mac, then uploads it to App Store Connect (appstore-upload.sh, after
# asking). Run it with `make release-mac-appstore`. Setup and limits: docs/app-store.md.
#
#   APPLE_TEAM_ID=ABCDE12345  required: the team ID (developer.apple.com, Account, Membership details)
#   PROFILE=path              required: the "Mac App Store Connect" provisioning profile of the app's bundle ID
#   APP_IDENTITY=name         certificate that signs the app (default "Apple Distribution")
#   INSTALLER_IDENTITY=name   certificate that signs the package (default "3rd Party Mac Developer Installer")
#   BUILD=n                   build number (CFBundleVersion); each upload of a version needs a higher one
#                             (default: one more than the last package built here for this version, else 1)
#   UPLOAD=0                  build only, do not upload (later: make release-mac-appstore-upload)
#   YES=1                     upload without asking
#
# APPLE_TEAM_ID, PROFILE, APP_IDENTITY and INSTALLER_IDENTITY are saved in .appstore.env (git-ignored) after the first
# build that gets past the checks, so the next builds need no variables. Variables given on the command line win.
#
# The build has no in-app updater and no private WebKit call (cargo --no-default-features) and runs in the App Sandbox
# (app/src-tauri/appstore/Entitlements.plist).
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

[ "$(uname -s)" = Darwin ] || die "this builds the Mac App Store package: run it on a Mac"

# Saved settings (from an earlier build); variables given on the command line win
settings=.appstore.env
given_team=${APPLE_TEAM_ID:-} given_profile=${PROFILE:-}
given_app=${APP_IDENTITY:-} given_installer=${INSTALLER_IDENTITY:-}
if [ -f "$settings" ]; then
  # shellcheck disable=SC1090
  . "./$settings"
fi
APPLE_TEAM_ID=${given_team:-${APPLE_TEAM_ID:-}}
PROFILE=${given_profile:-${PROFILE:-}}
APP_IDENTITY=${given_app:-${APP_IDENTITY:-Apple Distribution}}
INSTALLER_IDENTITY=${given_installer:-${INSTALLER_IDENTITY:-3rd Party Mac Developer Installer}}

[ -n "$APPLE_TEAM_ID" ] || die "set APPLE_TEAM_ID (docs/app-store.md)"
[ -n "$PROFILE" ] && [ -f "$PROFILE" ] || die "set PROFILE to the provisioning profile file (docs/app-store.md)"
PROFILE="$(cd "$(dirname "$PROFILE")" && pwd)/$(basename "$PROFILE")"

conf=app/src-tauri/tauri.conf.json
version=$(node -p "require('./$conf').version")
bundle_id=$(node -p "require('./$conf').identifier")

# Build number: one more than the last package built here for this version. No folder yet (first build, or after
# make clean) means none: `|| true`, or pipefail would end the script without a word.
if [ -z "${BUILD:-}" ]; then
  last=$({ find target/release-appstore -maxdepth 1 -name "$version-*" 2>/dev/null || true; } |
    sed -n "s|.*/$version-\([0-9][0-9]*\)\$|\1|p" | sort -n | tail -1)
  BUILD=$(( ${last:-0} + 1 ))
fi
[[ "$BUILD" =~ ^[0-9]+$ ]] || die "BUILD must be a whole number"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Certificates
security find-identity -v -p codesigning | grep -qF "$APP_IDENTITY" ||
  die "no signing certificate \"$APP_IDENTITY\" in the keychain (set APP_IDENTITY)"
security find-identity -v | grep -qF "$INSTALLER_IDENTITY" ||
  warn "no certificate \"$INSTALLER_IDENTITY\" found by 'security find-identity': productbuild may fail (set INSTALLER_IDENTITY)"

# The profile must be for this team and bundle ID
security cms -D -i "$PROFILE" > "$work/profile.plist" 2>/dev/null || die "cannot read the provisioning profile $PROFILE"
profile_app_id=$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.application-identifier' "$work/profile.plist")
[ "$profile_app_id" = "$APPLE_TEAM_ID.$bundle_id" ] ||
  die "the profile is for $profile_app_id, expected $APPLE_TEAM_ID.$bundle_id"

# Remember the settings for the next builds
printf '%s=%q\n' APPLE_TEAM_ID "$APPLE_TEAM_ID" PROFILE "$PROFILE" \
  APP_IDENTITY "$APP_IDENTITY" INSTALLER_IDENTITY "$INSTALLER_IDENTITY" > "$settings"

# Entitlements with the team and bundle ID
sed -e "s/__TEAM_ID__/$APPLE_TEAM_ID/g" -e "s/__BUNDLE_ID__/$bundle_id/g" \
  app/src-tauri/appstore/Entitlements.plist > "$work/Entitlements.plist"

# Configuration: tauri.appstore.conf.json plus the values of this build
node -e '
  const [base, entitlements, profile, identity, build] = process.argv.slice(1);
  const c = require(base);
  c.bundle.macOS = { signingIdentity: identity, entitlements, bundleVersion: build,
                     files: { "embedded.provisionprofile": profile } };
  console.log(JSON.stringify(c, null, 2));
' "$PWD/app/src-tauri/tauri.appstore.conf.json" "$work/Entitlements.plist" "$PROFILE" \
  "$APP_IDENTITY" "$BUILD" > "$work/config.json"

# Build (no updater: the App Store updates the app)
rustup target add aarch64-apple-darwin x86_64-apple-darwin
(cd app && npm run tauri -- build --target universal-apple-darwin --bundles app --config "$work/config.json" -- --no-default-features)

app=${CARGO_TARGET_DIR:-target}/universal-apple-darwin/release/bundle/macos/SkitchCraft.app
[ -d "$app" ] || die "no app at $app"
codesign --verify --deep --strict "$app" || die "the app signature is not valid"
codesign -d --entitlements - --xml "$app" 2>/dev/null | grep -q com.apple.security.app-sandbox ||
  die "the app is not sandboxed: the entitlements were not applied"
[ -f "$app/Contents/embedded.provisionprofile" ] || die "the provisioning profile is missing from the app"

# Package
out=target/release-appstore/$version-$BUILD
rm -rf "$out" && mkdir -p "$out"
pkg=$out/SkitchCraft-$version-$BUILD.pkg
xcrun productbuild --sign "$INSTALLER_IDENTITY" --component "$app" /Applications "$pkg"

echo
echo "Built $pkg (version $version, build $BUILD)."
if [ "${UPLOAD:-1}" = 0 ]; then
  echo "Upload it with make release-mac-appstore-upload (or Apple's Transporter app)."
  exit 0
fi
exec ./scripts/release/appstore-upload.sh "$pkg"
