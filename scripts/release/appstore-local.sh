#!/usr/bin/env bash
# Builds the Mac App Store version and runs it in the App Sandbox on this Mac, without TestFlight or a provisioning
# profile. Run it with `make appstore-local`. What to check: docs/app-store.md ("Open points").
#
#   IDENTITY=name   certificate that signs the app (default "-": a local signature). An "Apple Development"
#                   certificate keeps the same signature between builds, so the Screen Recording permission stays.
#   RUN=0           build and sign only, do not start the app
#
# Same build as appstore.sh (no updater, no private WebKit call, the same entitlements) but for this Mac's
# architecture only, without the two team ID entitlements (they need a provisioning profile) and without a package.
# The app prints its errors in this Terminal. To see what the sandbox blocks, in another Terminal:
#   log stream --style compact --predicate 'sender == "Sandbox"'
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || die "this runs the sandboxed app: run it on a Mac"
IDENTITY=${IDENTITY:--}
RUN=${RUN:-1}

bundle_id=$(node -p "require('./app/src-tauri/tauri.conf.json').identifier")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Entitlements of the store build, less the ones that need a provisioning profile
sed -e "s/__BUNDLE_ID__/$bundle_id/g" app/src-tauri/appstore/Entitlements.plist > "$work/Entitlements.plist"
/usr/libexec/PlistBuddy -c 'Delete :com.apple.application-identifier' \
  -c 'Delete :com.apple.developer.team-identifier' "$work/Entitlements.plist"

# Build (signing is done below, with the entitlements)
(cd app && npm run tauri -- build --bundles app --config src-tauri/tauri.appstore.conf.json -- --no-default-features)

app=${CARGO_TARGET_DIR:-target}/release/bundle/macos/SkitchCraft.app
[ -d "$app" ] || die "no app at $app"
codesign --force --deep --options runtime --sign "$IDENTITY" --entitlements "$work/Entitlements.plist" "$app"
codesign -d --entitlements - --xml "$app" 2>/dev/null | grep -q com.apple.security.app-sandbox ||
  die "the app is not sandboxed: the entitlements were not applied"

echo
echo "Built and signed $app (App Sandbox on)."
echo "Its data is in ~/Library/Containers/$bundle_id (delete it to start clean)."
if [ "$IDENTITY" = "-" ]; then
  echo "Local signature: after each build, remove SkitchCraft from System Settings > Privacy & Security >"
  echo "Screen Recording and allow it again."
fi
[ "$RUN" = 1 ] || exit 0

exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
echo "Starting it (Ctrl-C quits)..."
echo
exec "$app/Contents/MacOS/$exe"
