#!/usr/bin/env bash
# One-time setup for `make release-mac`: saves the notarization login and the updater key password in the login
# keychain, so the release needs no environment variables. Run it with `make release-mac-setup`; run it again to
# change a saved value.
set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || die "run it on a Mac"

# Names shared with scripts/release/mac.sh
KC_NOTARY=skitchcraft-notarization   # account: the Apple ID, password: its app-specific password
KC_UPDATER=skitchcraft-updater-key   # password: the password of ~/.tauri/skitchcraft.key

identity=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)
if [ -n "$identity" ]; then
  echo "Signing identity: $identity"
else
  echo "warning: no Developer ID Application certificate in the keychain (docs/beta.md, step 4)" >&2
fi

echo
echo "Notarization: your Apple ID and an app-specific password (https://account.apple.com, Sign-In and Security)."
read -rp "Apple ID e-mail: " apple_id
[ -n "$apple_id" ] || die "no Apple ID"
# -w as the last option makes `security` ask for the password itself (it never shows in the process list).
# -T lets the `security` tool read it back without a dialog; -U replaces an older item.
echo "At \"password data for new item\", paste the app-specific password (xxxx-xxxx-xxxx-xxxx), twice; nothing shows."
security add-generic-password -U -s "$KC_NOTARY" -a "$apple_id" -l "SkitchCraft notarization" -T /usr/bin/security -w
echo "Saved."

echo
read -rp "Also save the password of the updater key (~/.tauri/skitchcraft.key)? [Y/n] " answer
if [ "$answer" != n ] && [ "$answer" != N ]; then
  echo "At \"password data for new item\", type the updater key password, twice; nothing shows."
  security add-generic-password -U -s "$KC_UPDATER" -a "$USER" -l "SkitchCraft updater key" -T /usr/bin/security -w
  echo "Saved."
fi

echo
echo "Done. Build and publish with: make release-mac   (build only: PUBLISH=0 make release-mac)"
echo "The values are in Keychain Access, login keychain, under \"SkitchCraft notarization\" and \"SkitchCraft updater key\"."
