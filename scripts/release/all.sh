#!/usr/bin/env bash
# Builds and publishes every system from a Mac, one after the other, then pushes the tag. Run it with
# `make release-all`. The first step that fails stops the rest; run it again to continue: the systems of this version
# already online are skipped (scripts/release/online-state.mjs).
#
#   YES=0          ask before each upload (make release-all sets YES=1)
#   PUBLISH=0      build every system without uploading: nothing is skipped, no tag is pushed
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

MAKE=${MAKE:-make}
version=$(node -p "require('./app/src-tauri/tauri.conf.json').version")

# release <system of the manifest> <make target> [VAR=value]
release() {
  local system=$1 target=$2 state
  shift 2
  if [ "${PUBLISH:-1}" = 1 ]; then
    state=$(node scripts/release/online-state.mjs "$version" "$system") || die "could not read the release online; try again"
    case $state in
      online) echo "$system: $version is already online, skipped."; return ;;
      missing) ;;
      # going on would build the next system's latest.json without this one
      partial) die "the upload of $version for $system stopped before latest.json. Finish it, then run make release-all again:
  (cd site && npx wrangler r2 object put skitchcraft-releases/latest.json --file ../target/$target/$version/latest.json --remote --content-type application/json)" ;;
      *) die "unknown state of $system: $state" ;;
    esac
  fi
  "$MAKE" "$target" "$@" || die "$target failed. Once it is fixed, run make release-all again: it skips the systems already online."
}

# check <system of the manifest> <script> [VAR=value]: are the tools of its build there? Not needed once it is online.
ready=1
check() {
  local system=$1 script=$2 state=missing
  shift 2
  if [ "${PUBLISH:-1}" = 1 ]; then
    state=$(node scripts/release/online-state.mjs "$version" "$system") || die "could not read the release online; try again"
  fi
  [ "$state" != missing ] || env CHECK=1 "$@" "$script" || ready=0
}

# What is missing for any system stops here, all of it listed, before macOS is published.
check windows ./scripts/release/windows.sh
check linux ./scripts/release/linux.sh ARCH=x86_64
check linux-arm64 ./scripts/release/linux.sh ARCH=aarch64
[ "$ready" = 1 ] || die "nothing was built: fix the errors above, then run make release-all again"

release macos release-mac
release windows release-windows
release linux release-linux ARCH=x86_64
release linux-arm64 release-linux-arm64

[ "${PUBLISH:-1}" = 1 ] || { echo "PUBLISH=0: nothing uploaded, no tag pushed."; exit 0; }
"$MAKE" release-tag
