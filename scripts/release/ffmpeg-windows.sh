#!/usr/bin/env bash
# Builds the ffmpeg.exe that ships inside the Windows installer (decision D25), from the official source archive:
# only the parts SkitchCraft uses, LGPL 2.1 or later (no --enable-gpl, no --enable-nonfree), no outside library.
# H.264 is encoded by Windows itself (Media Foundation, h264_mf).
#
#   scripts/release/ffmpeg-windows.sh          build into target/ffmpeg-windows/dist (nothing to do when it is there)
#
# Needs a MinGW-w64 GCC, nasm and make:
#   - Linux: apt install gcc-mingw-w64-x86-64 nasm make xz-utils
#   - Mac: brew install mingw-w64 nasm (make release-windows-setup does it)
#   - Windows: Git Bash has no compiler; run it in an MSYS2 MINGW64 shell (pacman -S make mingw-w64-x86_64-gcc
#     mingw-w64-x86_64-nasm), or put the "ffmpeg-windows" artifact of a Release workflow run in target/ffmpeg-windows/dist
#
# app/src-tauri/tauri.ffmpeg.conf.json puts the result in the installer. The license asks us to offer the exact source
# of what we ship: dist/source/ holds it, and the release uploads it next to the installer.
#
# To update: set VERSION, check the archive's signature by hand (https://ffmpeg.org/download.html#releases), set SHA256.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }

VERSION=8.1.4
SHA256=8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac
TRIPLE=x86_64-pc-windows-msvc # the name Tauri wants for a bundled program; the build itself is MinGW

work=target/ffmpeg-windows
dist=$work/dist
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi | cut -d' ' -f1; }

# this script holds the version and every option: its hash says whether dist is up to date
stamp=$(tr -d '\r' < scripts/release/ffmpeg-windows.sh | sha256)
if [ -f "$dist/ffmpeg-$TRIPLE.exe" ] && [ "$(cat "$dist/stamp" 2>/dev/null)" = "$stamp" ]; then
  echo "ffmpeg $VERSION for Windows: already built in $dist"
  exit 0
fi

case "$(uname -s)" in
  MINGW* | MSYS*) cross= ;;
  *) cross=x86_64-w64-mingw32- ;;
esac
for tool in "${cross}gcc" nasm make curl tar; do
  command -v "$tool" >/dev/null || die "$tool is missing: see the top of scripts/release/ffmpeg-windows.sh"
done

archive=ffmpeg-$VERSION.tar.xz
mkdir -p "$work"
if [ ! -f "$work/$archive" ] || [ "$(sha256 "$work/$archive")" != "$SHA256" ]; then
  curl -fsSL --retry 3 -o "$work/$archive" "https://ffmpeg.org/releases/$archive"
fi
[ "$(sha256 "$work/$archive")" = "$SHA256" ] || die "$archive does not have the expected SHA-256"

rm -rf "$dist" "$work/ffmpeg-$VERSION"
tar -xJf "$work/$archive" -C "$work"

options=(
  --disable-everything --disable-autodetect --disable-network --disable-doc --disable-debug
  --disable-ffplay --disable-ffprobe --disable-pthreads --enable-w32threads --enable-static --disable-shared
  # recording: the screen, the microphone, Windows' own H.264 encoder (mpeg4: when Windows has none); h264_mf does not
  # compile without d3d11va
  --enable-mediafoundation --enable-d3d11va --enable-indev=gdigrab,dshow,lavfi
  --enable-encoder=h264_mf,mpeg4,aac,rawvideo,pam,pcm_s16le,wrapped_avframe
  # no HEVC (patent licenses); the computer's own ffmpeg, when there is one, reads it
  --enable-decoder=h264,mpeg4,mjpeg,prores,qtrle,vp9,bmp,rawvideo,wrapped_avframe
  --enable-decoder=aac,mp3,alac,ac3,opus,flac,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_f32le,pcm_u8
  --enable-parser=h264,mpeg4video,mjpeg,vp9,aac,mpegaudio,ac3,opus,flac
  --enable-demuxer=mov,concat,rawvideo,pcm_f32le,pcm_s16le,pcm_s24le,pcm_s32le
  --enable-muxer=mp4,mov,rawvideo,image2pipe,null
  --enable-bsf=aac_adtstoasc,h264_mp4toannexb,extract_extradata,vp9_superframe,vp9_superframe_split,null
  --enable-protocol=file,pipe,fd
  --enable-filter=scale,format,null,setpts,fps,trim,hflip,vflip,transpose,rotate,color,testsrc
  --enable-filter=aresample,aformat,anull,asetpts,atrim,atempo,adelay,apad,amix,anullsrc,sine
  --extra-ldflags=-static --extra-version=skitchcraft
)
if [ -n "$cross" ]; then
  options+=(--enable-cross-compile --target-os=mingw32 --arch=x86_64 "--cross-prefix=$cross" --pkg-config=false)
fi

echo "Building ffmpeg $VERSION for Windows (a few minutes the first time)."
jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
(
  cd "$work/ffmpeg-$VERSION"
  ./configure "${options[@]}" > configure.log 2>&1 || { tail -20 configure.log ffbuild/config.log >&2; exit 1; }
  # a name that is not an option of this version is only a warning for configure
  if grep -i 'did not match anything' configure.log >&2; then echo "error: unknown component" >&2; exit 1; fi
  grep -q '^License: LGPL version 2.1 or later' configure.log || { echo "error: the build is not LGPL 2.1" >&2; exit 1; }
  make -j"$jobs" ffmpeg.exe > make.log 2>&1 || { tail -40 make.log >&2; exit 1; }
)

mkdir -p "$dist/licenses" "$dist/source"
"${cross}strip" -o "$dist/ffmpeg-$TRIPLE.exe" "$work/ffmpeg-$VERSION/ffmpeg.exe"
cp "$work/ffmpeg-$VERSION/COPYING.LGPLv2.1" "$dist/licenses/"
cat > "$dist/licenses/README.txt" <<TXT
ffmpeg.exe in the SkitchCraft folder is FFmpeg $VERSION (https://ffmpeg.org), (c) the FFmpeg developers.

SkitchCraft uses it as a separate program to record and edit videos. FFmpeg is licensed under the GNU Lesser General
Public License, version 2.1 or later: see COPYING.LGPLv2.1. It is built without any change to its source code.
FFmpeg is a trademark of Fabrice Bellard, originator of the FFmpeg project.

Source code of this exact build: ffmpeg-$VERSION-skitchcraft-source.tar, in the same download folder as this version of
SkitchCraft: https://skitchcraft.com/download/<SkitchCraft version>/ffmpeg-$VERSION-skitchcraft-source.tar
It holds the original archive ($archive, SHA-256 $SHA256)
and the script that builds it.

You may replace ffmpeg.exe with your own build. When another ffmpeg is installed on the computer (on the PATH, or with
winget), SkitchCraft uses that one first.
TXT
cp scripts/release/ffmpeg-windows.sh "$work/"
tar -cf "$dist/source/ffmpeg-$VERSION-skitchcraft-source.tar" -C "$work" "$archive" ffmpeg-windows.sh
echo "$stamp" > "$dist/stamp"
rm -rf "$work/ffmpeg-$VERSION" "$work/ffmpeg-windows.sh"
echo "Built $dist:"
ls -lh "$dist" "$dist/source"
