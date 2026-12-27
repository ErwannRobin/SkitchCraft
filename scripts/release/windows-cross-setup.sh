#!/usr/bin/env bash
# One-time setup to build the Windows installer on a Mac (Tauri's cross-compilation, experimental:
# https://v2.tauri.app/distribute/windows-installer/#build-windows-apps-on-linux-and-macos). Run it with
# `make release-windows-setup`; running it again only installs what is missing.
#
# It installs NSIS (makensis, which makes the installer), LLVM (clang-cl, llvm-lib) and LLD (lld-link; a separate
# formula since Homebrew's LLVM 20) with Homebrew, MinGW-w64 and nasm (which build the ffmpeg.exe that ships with the
# app, scripts/release/ffmpeg-windows.sh), the
# Rust target x86_64-pc-windows-msvc, and cargo-xwin, which downloads Microsoft's CRT and Windows SDK on the first
# build (accepting Microsoft's license for them) and runs cargo with them.
#
# Then `make release-windows` builds (and publishes) the Windows release on the Mac; `PUBLISH=0 make release-windows`
# builds only.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

TARGET=x86_64-pc-windows-msvc

[ "$(uname -s)" = Darwin ] || die "this sets up the Windows build on a Mac (on Windows, nothing is needed beyond the Tauri prerequisites)"
command -v brew >/dev/null || die "Homebrew is needed: https://brew.sh"
command -v rustup >/dev/null || die "rustup is needed: https://rustup.rs"

for formula in nsis llvm lld mingw-w64 nasm; do
  if brew list --formula "$formula" >/dev/null 2>&1; then
    echo "$formula: installed"
  else
    brew install "$formula"
  fi
done

# Added to the toolchain pinned in rust-toolchain.toml (this runs from the repository root).
rustup target add "$TARGET"

if command -v cargo-xwin >/dev/null; then
  echo "cargo-xwin: installed ($(cargo xwin --version 2>/dev/null || echo 'version unknown'))"
else
  cargo install --locked cargo-xwin
fi

# Homebrew's LLVM is not on the PATH by default (it would hide Apple's clang); scripts/release/windows.sh adds both.
llvm_bin=$(brew --prefix llvm)/bin
lld_bin=$(brew --prefix lld)/bin
echo
echo "Check:"
echo "  makensis   $(makensis -VERSION 2>/dev/null || echo MISSING)"
echo "  clang-cl   $("$llvm_bin/clang-cl" --version 2>/dev/null | head -1 || echo MISSING)"
echo "  lld-link   $(PATH="$lld_bin:$llvm_bin:$PATH" lld-link --version 2>/dev/null | head -1 || echo MISSING)"
echo "  mingw-w64  $(x86_64-w64-mingw32-gcc --version 2>/dev/null | head -1 || echo MISSING)"
echo "  nasm       $(nasm -v 2>/dev/null || echo MISSING)"
echo "  target     $(rustup target list --installed | grep -x "$TARGET" || echo MISSING)"
echo
echo "Ready. Build the Windows release with: PUBLISH=0 make release-windows (build only) or make release-windows."
echo "Test the installer on a real Windows PC or VM before publishing."
