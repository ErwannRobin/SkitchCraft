#!/bin/sh
# Installs SkitchCraft on Linux: https://skitchcraft.com/linux
#
#   curl -fsSL https://skitchcraft.com/install.sh | sh
#   curl -fsSL https://skitchcraft.com/install.sh | sh -s -- --appimage    (or --deb, --rpm, --flatpak)
#   curl -fsSL https://skitchcraft.com/install.sh | sh -s -- --dry-run     (only say what it would do)
#
# It finds the processor (x86_64 or ARM64) and the kind of package the system installs, downloads the newest
# SkitchCraft for them from skitchcraft.com/download, and installs it:
#   - Debian, Ubuntu and the like (apt): the .deb, with sudo;
#   - Fedora, openSUSE, RHEL and the like (dnf, zypper, yum): the .rpm, with sudo;
#   - any other system: the AppImage, in ~/.local/bin, with a menu entry. Nothing needs root.
# Every app but the Flatpak updates itself afterwards.
#
# Everything is in functions, run on the last line: a download cut short runs nothing.
set -eu

# SKITCHCRAFT_DOWNLOAD_URL: another server, for tests
BASE=${SKITCHCRAFT_DOWNLOAD_URL:-https://skitchcraft.com/download}
SOURCE=install-script

say() { printf '%s\n' "$*"; }
die() { printf 'skitchcraft: %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

usage() {
  say "usage: install.sh [--appimage | --deb | --rpm | --flatpak] [--dry-run]"
  say "Installs SkitchCraft for this computer's processor; without an option, the package its system installs."
}

# The processor, as the download links name it: "" for x86_64, "-arm64" for ARM64.
arch_suffix() {
  case $(uname -m) in
    x86_64 | amd64) echo "" ;;
    aarch64 | arm64) echo "-arm64" ;;
    *) die "SkitchCraft is made for x86_64 and ARM64 (aarch64) computers, not $(uname -m)" ;;
  esac
}

# The kind of package this system installs: deb, rpm, or appimage when it has neither tool.
detect_format() {
  if has apt-get && has dpkg; then echo deb
  elif has rpm && { has dnf || has zypper || has yum; }; then echo rpm
  else echo appimage
  fi
}

# Runs a command as root: directly for root, else with sudo or doas.
as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"
  elif has sudo; then sudo "$@"
  elif has doas; then doas "$@"
  else die "this needs root (no sudo or doas): run it as root, or install the AppImage (--appimage)"
  fi
}

# Downloads the package of a link into a folder; prints the file's path.
download() { # <link> <folder>
  has curl || die "curl is needed"
  url=$(curl -fsSIL -o /dev/null -w '%{url_effective}' "$BASE/$1?src=$SOURCE") ||
    die "no $1 package to download (is it published for this processor yet? see https://skitchcraft.com/linux)"
  name=${url##*/}
  name=${name%%\?*}
  case $name in
    SkitchCraft*) ;;
    *) die "unexpected download: $url" ;;
  esac
  say "Downloading $name…" >&2
  curl -fL --progress-bar -o "$2/$name" "$url" || die "the download of $name failed"
  echo "$2/$name"
}

install_appimage() { # <file>
  bin="$HOME/.local/bin"
  apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  icons="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
  mkdir -p "$bin" "$apps" "$icons"
  # The in-app updater replaces this file in place.
  install -m 755 "$1" "$bin/SkitchCraft.AppImage"
  curl -fsSL -o "$icons/skitchcraft.png" "${BASE%/download}/img/icon.png" || true
  cat > "$apps/skitchcraft.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=SkitchCraft
Comment=Capture, annotate and share
Exec="$bin/SkitchCraft.AppImage" %F
Icon=skitchcraft
Terminal=false
Categories=Graphics;Utility;
EOF
  has update-desktop-database && update-desktop-database "$apps" >/dev/null 2>&1 || true
  say "SkitchCraft is in $bin/SkitchCraft.AppImage, and in your applications menu."
  # Tauri's AppImage needs FUSE 2 to start.
  fuse=0
  for lib in /usr/lib/libfuse.so.2 /usr/lib64/libfuse.so.2 /usr/lib/*/libfuse.so.2 /lib/*/libfuse.so.2; do
    [ -e "$lib" ] && fuse=1
  done
  if [ "$fuse" = 0 ]; then
    say "If it does not start, install FUSE 2: libfuse2 (Debian, Ubuntu 22.04), libfuse2t64 (Ubuntu 24.04 and later) or fuse-libs (Fedora)."
  fi
}

install_package() { # <format> <file>
  case $1 in
    deb) as_root apt-get install -y "$2" ;;
    rpm)
      if has dnf; then as_root dnf install -y "$2"
      elif has zypper; then as_root zypper --non-interactive install --allow-unsigned-rpm "$2"
      else as_root yum install -y "$2"
      fi ;;
    flatpak)
      has flatpak || die "flatpak is not installed"
      flatpak install --user -y "$2" ;;
    appimage) install_appimage "$2" ;;
  esac
}

main() {
  format=""
  dry=0
  for arg in "$@"; do
    case $arg in
      --appimage) format=appimage ;;
      --deb) format=deb ;;
      --rpm) format=rpm ;;
      --flatpak) format=flatpak ;;
      --dry-run) dry=1 ;;
      -h | --help) usage; exit 0 ;;
      *) usage >&2; exit 2 ;;
    esac
  done
  [ "$(uname -s)" = Linux ] || die "this script is for Linux; for macOS and Windows, see https://skitchcraft.com"
  suffix=$(arch_suffix)
  [ -n "$format" ] || format=$(detect_format)
  case $format in
    appimage) link="linux$suffix" ;;
    *) link="linux$suffix-$format" ;;
  esac

  say "SkitchCraft for $(uname -m): $format ($BASE/$link)"
  [ "$dry" = 0 ] || exit 0

  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  # apt reads the file as its own user (_apt): the folder must be readable by everyone.
  chmod 755 "$dir"
  file=$(download "$link" "$dir")
  chmod 644 "$file"
  install_package "$format" "$file"
  say "Done. Start SkitchCraft from your applications menu."
}

main "$@"
