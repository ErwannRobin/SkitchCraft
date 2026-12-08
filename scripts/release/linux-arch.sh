# shellcheck shell=bash
# The processor of a Linux build, shared by scripts/release/linux-build.sh, linux.sh, linux-setup.sh and upload.sh.
# Sourced, after `die` is defined. Reads ARCH (x86_64 or aarch64; default: this computer's on Linux, x86_64 where the
# build runs in Docker) and sets:
#   ARCH      x86_64 or aarch64 (exported)
#   machine   this computer's processor, in the same words
#   platform  the Docker platform (linux/amd64, linux/arm64)
#   system    the release system: linux or linux-arm64 (scripts/release/check-version.mjs, upload.sh); also the
#             folder of the files (target/release-<system>/<version>/<system>/)
#   image     the Docker image the build runs in
#   suffix    "" or -arm64, for the names of Docker volumes and build folders

use_docker() { [ "${SC_IN_DOCKER:-}" != 1 ] && { [ "$(uname -s)" != Linux ] || [ "${DOCKER:-}" = 1 ]; }; }

machine=$(uname -m)
[ "$machine" != arm64 ] || machine=aarch64 # macOS
if [ -z "${ARCH:-}" ]; then
  if use_docker; then ARCH=x86_64; else ARCH=$machine; fi
fi
case $ARCH in
  x86_64) platform=linux/amd64 system=linux suffix= ;;
  aarch64|arm64) ARCH=aarch64 platform=linux/arm64 system=linux-arm64 suffix=-arm64 ;;
  *) die "ARCH=$ARCH: the Linux build is for x86_64 or aarch64" ;;
esac
image=skitchcraft-linux-build$suffix
export ARCH
