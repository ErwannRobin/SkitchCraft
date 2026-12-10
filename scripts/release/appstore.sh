#!/usr/bin/env bash
# Builds the Mac App Store package (.pkg) on this Mac, ready to upload with Apple's Transporter app.
# Run it with `make release-mac-appstore`. Setup and limits: docs/app-store.md.
#
#   APPLE_TEAM_ID=ABCDE12345  required: the team ID (developer.apple.com, Account, Membership details)
#   PROFILE=path              required: the "Mac App Store Connect" provisioning profile of the app's bundle ID
#   APP_IDENTITY=name         certificate that signs the app (default "Apple Distribution")
#   INSTALLER_IDENTITY=name   certificate that signs the package (default "3rd Party Mac Developer Installer")
#   BUILD=n                   build number (CFBundleVersion); each upload of a version needs a higher one (default 1)
#
# The build has no in-app updater and no private WebKit call (cargo --no-default-features) and runs in the App Sandbox
# (app/src-tauri/appstore/Entitlements.plist).
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

[ "$(uname -s)" = Darwin ] || die "this builds the Mac App Store package: run it on a Mac"
[ -n "${APPLE_TEAM_ID:-}" ] || die "set APPLE_TEAM_ID (docs/app-store.md)"
[ -n "${PROFILE:-}" ] && [ -f "$PROFILE" ] || die "set PROFILE to the provisioning profile file (docs/app-store.md)"
APP_IDENTITY=${APP_IDENTITY:-Apple Distribution}
INSTALLER_IDENTITY=${INSTALLER_IDENTITY:-3rd Party Mac Developer Installer}
BUILD=${BUILD:-1}

conf=app/src-tauri/tauri.conf.json
version=$(node -p "require('./$conf').version")
bundle_id=$(node -p "require('./$conf').identifier")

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
' "$PWD/app/src-tauri/tauri.appstore.conf.json" "$work/Entitlements.plist" "$(cd "$(dirname "$PROFILE")" && pwd)/$(basename "$PROFILE")" \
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
echo "Upload it with Apple's Transporter app, then pick the build in App Store Connect."
