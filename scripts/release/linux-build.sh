#!/usr/bin/env bash
# Builds the Linux installers: .AppImage, .deb, .rpm and the Flatpak, for x86_64 or ARM64 (aarch64). Run it with
# `make bundle-linux`; `make release-linux` (scripts/release/linux.sh) runs it before publishing.
#   - on Linux, here (system libraries and Flatpak tools: make release-linux-setup), for this computer's processor;
#   - elsewhere (a Mac), in Docker: an Ubuntu 22.04 image made by make release-linux-setup (packaging/linux/Dockerfile).
#     A processor other than Docker's is emulated: expect it to be slow (x86_64 on an Apple silicon Mac).
#
#   ARCH=aarch64   the processor: x86_64 or aarch64 (default: this computer's on Linux, x86_64 in Docker)
#   OUT=path       where this version's files go (default target/release-linux/<version>/linux, or linux-arm64 for
#                  aarch64; in Docker, a path inside the repository)
#   FLATPAK=0      no Flatpak
#   CHECK=1        only check that the tools are there, build nothing
#   DOCKER=1       build in Docker on Linux too
#   DOCKER_ARGS=…  more `docker run` options (a proxy, for example: "--network host -e HTTPS_PROXY")
#
# With TAURI_SIGNING_PRIVATE_KEY (and its password) set, as make release-linux does, the AppImage, the .deb and the
# .rpm are signed for the in-app updater (.sig files). Without it, they are not.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

# shellcheck source=scripts/release/linux-arch.sh
. scripts/release/linux-arch.sh
version=$(node -p "require('./app/src-tauri/tauri.conf.json').version")
OUT=${OUT:-target/release-linux/$version/$system}
FLATPAK=${FLATPAK:-1}

if use_docker; then
  command -v docker >/dev/null || die "Docker is needed to build for Linux here (Docker Desktop, or OrbStack on a Mac)"
  docker version >/dev/null 2>&1 || die "Docker is not running: start it (Docker Desktop, or OrbStack on a Mac)"
  docker image inspect "$image" >/dev/null 2>&1 || die "no $image Docker image: run ARCH=$ARCH make release-linux-setup"
  [ "${CHECK:-0}" != 1 ] || { echo "Linux $ARCH build: Docker and its image are there."; exit 0; }
  # Docker emulates a processor other than its own (x86_64 on an Apple silicon Mac): scripts/flatpak.sh then builds
  # the Flatpak without the sandbox's seccomp filter, which the emulator cannot load.
  docker_arch=$(docker info --format '{{.Architecture}}')
  [ "$docker_arch" != arm64 ] || docker_arch=aarch64
  SC_EMULATED=0
  [ "$docker_arch" = "$ARCH" ] || SC_EMULATED=1
  export SC_EMULATED
  # --privileged: flatpak-builder runs the build in its own sandbox (bubblewrap).
  # The UI dependencies and the Rust build are Linux ones, for that processor: they stay in Docker volumes and
  # target/linux-docker[-arm64], apart from this computer's.
  # The Flatpak runtime is in a Docker volume too: in the image's layers (overlayfs), flatpak-builder cannot update it
  # ("Invalid cross-device link", then a crash). Docker fills the empty volume from the image at its first use.
  # npm's downloads are in a volume as well, so that a build stopped by the network does not fetch them all again.
  # shellcheck disable=SC2086 # DOCKER_ARGS is a list of options
  docker run --rm --platform "$platform" --privileged ${DOCKER_ARGS:-} \
    -v "$PWD:/src" -w /src \
    -v "skitchcraft-linux$suffix-flatpak:/root/.local/share/flatpak" \
    -v "skitchcraft-linux$suffix-node-modules:/src/app/node_modules" \
    -v skitchcraft-linux-npm:/root/.npm \
    -v skitchcraft-linux-cargo:/usr/local/cargo/registry \
    -v "skitchcraft-linux$suffix-rustup:/usr/local/rustup" \
    -e SC_IN_DOCKER=1 -e SC_EMULATED -e "CARGO_TARGET_DIR=/src/target/linux-docker$suffix" -e OUT -e FLATPAK -e ARCH \
    -e TAURI_SIGNING_PRIVATE_KEY -e TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
    "$image" scripts/release/linux-build.sh
  exit
fi

[ "$machine" = "$ARCH" ] || die "this computer is $machine, not $ARCH: build $ARCH in Docker (DOCKER=1, emulated)"
pkg-config --exists webkit2gtk-4.1 || die "WebKitGTK 4.1 is missing: run make release-linux-setup"
if [ "$FLATPAK" = 1 ]; then
  for tool in flatpak flatpak-builder; do
    command -v "$tool" >/dev/null || die "$tool is missing: run make release-linux-setup (or set FLATPAK=0)"
  done
fi
[ "${CHECK:-0}" != 1 ] || { echo "Linux $ARCH build: the tools are there."; exit 0; }

# npm ci, tried again when it fails: the network can drop a connection during the downloads (ECONNRESET). Each try
# continues from npm's cache.
npm_ci() {
  local try
  for try in 1 2 3; do
    (cd app && npm ci --fetch-retries=5 --maxsockets=5) && return
    [ "$try" = 3 ] || { echo "npm ci failed (try $try of 3): trying again in 10 seconds" >&2; sleep 10; }
  done
  die "npm ci failed 3 times: see npm's error above"
}

if [ "${SC_IN_DOCKER:-}" = 1 ]; then
  rustup toolchain install # the one of rust-toolchain.toml, kept in a Docker volume
  npm_ci
elif [ ! -f app/node_modules/.package-lock.json ]; then
  npm_ci
fi

# Updater signing, when the key is given
config='{}'
if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  config='{"bundle":{"createUpdaterArtifacts":true}}'
fi
# The Tauri CLI treats an empty variable as a value.
[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ] || unset TAURI_SIGNING_PRIVATE_KEY
[ -n "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" ] || unset TAURI_SIGNING_PRIVATE_KEY_PASSWORD

(cd app && npm run tauri -- build --bundles appimage,deb,rpm --config "$config")

bundle=${CARGO_TARGET_DIR:-target}/release/bundle
rm -rf "$OUT" && mkdir -p "$OUT"
# Only this version's files: the folders keep those of earlier builds.
shopt -s nullglob
for f in "$bundle"/appimage/*_"$version"_*.AppImage* "$bundle"/deb/*_"$version"_*.deb* "$bundle"/rpm/*-"$version"-*.rpm*; do
  cp "$f" "$OUT/"
done
deb=("$OUT"/*.deb)
[ ${#deb[@]} -eq 1 ] || die "no .deb of $version in $bundle/deb"
compgen -G "$OUT/*.AppImage" >/dev/null || die "no .AppImage of $version in $bundle/appimage"
compgen -G "$OUT/*.rpm" >/dev/null || die "no .rpm of $version in $bundle/rpm"

if [ "$FLATPAK" = 1 ]; then
  scripts/flatpak.sh "${deb[0]}" "$OUT/SkitchCraft_${version}_${ARCH}.flatpak"
fi

echo
echo "SkitchCraft $version for Linux $ARCH in $OUT:"
ls -lh "$OUT"
