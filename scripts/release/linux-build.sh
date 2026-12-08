#!/usr/bin/env bash
# Builds the Linux installers: .AppImage, .deb, .rpm and the Flatpak (x86_64). Run it with `make bundle-linux`; `make
# release-linux` (scripts/release/linux.sh) runs it before publishing.
#   - on Linux, here (system libraries and Flatpak tools: make release-linux-setup);
#   - elsewhere (a Mac), in Docker: an Ubuntu 22.04 image made by make release-linux-setup (packaging/linux/Dockerfile).
#     On an Apple silicon Mac the x86_64 build is emulated: expect it to be slow.
#
#   OUT=path       where this version's files go (default target/release-linux/<version>/linux; in Docker, a path
#                  inside the repository)
#   FLATPAK=0      no Flatpak
#   DOCKER=1       build in Docker on Linux too
#   DOCKER_ARGS=…  more `docker run` options (a proxy, for example: "--network host -e HTTPS_PROXY")
#
# With TAURI_SIGNING_PRIVATE_KEY (and its password) set, as make release-linux does, the AppImage, the .deb and the
# .rpm are signed for the in-app updater (.sig files). Without it, they are not.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

IMAGE=skitchcraft-linux-build
version=$(node -p "require('./app/src-tauri/tauri.conf.json').version")
OUT=${OUT:-target/release-linux/$version/linux}
FLATPAK=${FLATPAK:-1}

if [ "${SC_IN_DOCKER:-}" != 1 ] && { [ "$(uname -s)" != Linux ] || [ "${DOCKER:-}" = 1 ]; }; then
  command -v docker >/dev/null || die "Docker is needed to build for Linux here (Docker Desktop, or OrbStack on a Mac)"
  docker image inspect "$IMAGE" >/dev/null 2>&1 || die "no $IMAGE Docker image: run make release-linux-setup"
  # Docker on an Apple silicon Mac (an arm64 machine) emulates the x86_64 build: scripts/flatpak.sh then builds the
  # Flatpak without the sandbox's seccomp filter, which the emulator cannot load.
  SC_EMULATED=0
  [ "$(docker info --format '{{.Architecture}}')" = x86_64 ] || SC_EMULATED=1
  export SC_EMULATED
  # --privileged: flatpak-builder runs the build in its own sandbox (bubblewrap).
  # The UI dependencies and the Rust build are Linux ones: they stay in Docker volumes and target/linux-docker, apart
  # from this computer's.
  # shellcheck disable=SC2086 # DOCKER_ARGS is a list of options
  docker run --rm --platform linux/amd64 --privileged ${DOCKER_ARGS:-} \
    -v "$PWD:/src" -w /src \
    -v skitchcraft-linux-node-modules:/src/app/node_modules \
    -v skitchcraft-linux-cargo:/usr/local/cargo/registry \
    -v skitchcraft-linux-rustup:/usr/local/rustup \
    -e SC_IN_DOCKER=1 -e SC_EMULATED -e CARGO_TARGET_DIR=/src/target/linux-docker -e OUT -e FLATPAK \
    -e TAURI_SIGNING_PRIVATE_KEY -e TAURI_SIGNING_PRIVATE_KEY_PASSWORD \
    "$IMAGE" scripts/release/linux-build.sh
  exit
fi

[ "$(uname -m)" = x86_64 ] || die "the Linux build is for x86_64, this is $(uname -m)"
pkg-config --exists webkit2gtk-4.1 || die "WebKitGTK 4.1 is missing: run make release-linux-setup"

if [ "${SC_IN_DOCKER:-}" = 1 ]; then
  rustup toolchain install # the one of rust-toolchain.toml, kept in a Docker volume
  (cd app && npm ci)
elif [ ! -f app/node_modules/.package-lock.json ]; then
  (cd app && npm ci)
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
  scripts/flatpak.sh "${deb[0]}" "$OUT/SkitchCraft_${version}_x86_64.flatpak"
fi

echo
echo "SkitchCraft $version for Linux in $OUT:"
ls -lh "$OUT"
