#!/usr/bin/env bash
# Makes the Flatpak (a single .flatpak file) from the .deb that Tauri built, with packaging/flatpak. Run by
# scripts/release/linux-build.sh (make bundle-linux, make release-linux) and the Release workflow.
#
#   scripts/flatpak.sh <file.deb> <out.flatpak>
#
# Needs flatpak and flatpak-builder (make release-linux-setup). The GNOME runtime is installed for the user from
# Flathub when missing. Installing the file also fetches the runtime from Flathub:
#   flatpak install --user SkitchCraft_<version>_x86_64.flatpak
set -euo pipefail

cd "$(dirname "$0")/.."
die() { echo "error: $*" >&2; exit 1; }

[ $# -eq 2 ] || die "usage: $0 <file.deb> <out.flatpak>"
deb=$1
out=$2
[ -f "$deb" ] || die "no $deb"
for tool in flatpak flatpak-builder; do
  command -v "$tool" >/dev/null || die "$tool is missing: run make release-linux-setup"
done

APP_ID=com.skitchcraft.SkitchCraft
FLATHUB=https://dl.flathub.org/repo/flathub.flatpakrepo
work=${CARGO_TARGET_DIR:-target}/flatpak
rm -rf "$work/src" "$work/repo" && mkdir -p "$work/src" "$(dirname "$out")"
cp packaging/flatpak/* "$work/src/"
cp "$deb" "$work/src/skitchcraft.deb"

flatpak remote-add --user --if-not-exists flathub "$FLATHUB"
# Emulated x86_64 (Docker on an Apple silicon Mac, set by scripts/release/linux-build.sh): bwrap cannot load the
# sandbox's seccomp filter ("prctl(PR_SET_SECCOMP): Invalid argument"), so the build sandbox runs without it.
if [ "${SC_EMULATED:-}" = 1 ]; then
  export FLATPAK_BWRAP=$PWD/scripts/bwrap-no-seccomp.sh
fi
# --disable-rofiles-fuse: no FUSE in containers (Docker, CI); it only saves disk space
flatpak-builder --user --install-deps-from=flathub --force-clean --disable-rofiles-fuse \
  --state-dir="$work/state" --repo="$work/repo" "$work/build" "$work/src/$APP_ID.yml"
# --runtime-repo: installing the file fetches the GNOME runtime from Flathub
flatpak build-bundle --runtime-repo="$FLATHUB" "$work/repo" "$out" "$APP_ID"
rm -rf "$work/src" "$work/build"
echo "Flatpak: $out"
