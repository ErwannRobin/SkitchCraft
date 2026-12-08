#!/usr/bin/env bash
# Installs what `make bundle-linux` and `make release-linux` need (scripts/release/linux-build.sh). Run it with
# `make release-linux-setup`:
#   - on Debian, Ubuntu or Fedora: the system libraries (WebKitGTK 4.1, GTK 3…), flatpak and flatpak-builder (sudo),
#     then the Flatpak runtime from Flathub, for this user;
#   - elsewhere (a Mac): the Docker image the build runs in (packaging/linux/Dockerfile, about 3 GB with the runtime),
#     for x86_64, or for ARM64 with ARCH=aarch64 (each processor has its own image).
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

if [ "$(uname -s)" != Linux ] || [ "${DOCKER:-}" = 1 ]; then
  command -v docker >/dev/null || die "install Docker first (Docker Desktop, or OrbStack on a Mac)"
  # shellcheck source=scripts/release/linux-arch.sh
  . scripts/release/linux-arch.sh
  docker build --platform "$platform" -t "$image" -f packaging/linux/Dockerfile packaging
  echo "Ready: ARCH=$ARCH make bundle-linux builds in Docker."
  exit
fi

if command -v apt-get >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y build-essential curl file patchelf libwebkit2gtk-4.1-dev libgtk-3-dev \
    libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev flatpak flatpak-builder desktop-file-utils elfutils
elif command -v dnf >/dev/null; then
  sudo dnf install -y gcc gcc-c++ make curl file patchelf webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel \
    librsvg2-devel libxdo-devel openssl-devel flatpak flatpak-builder desktop-file-utils elfutils
else
  die "install the Tauri prerequisites (https://v2.tauri.app/start/prerequisites/), flatpak and flatpak-builder yourself"
fi

runtime=$(sed -n 's/^runtime-version: "\(.*\)"/\1/p' packaging/flatpak/com.skitchcraft.SkitchCraft.yml)
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y --noninteractive flathub "org.gnome.Platform//$runtime" "org.gnome.Sdk//$runtime"
echo "Ready: make bundle-linux builds here."
