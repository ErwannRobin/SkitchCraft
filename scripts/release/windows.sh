#!/usr/bin/env bash
# Builds the Windows release on this PC and publishes it to skitchcraft.com/download, as the Release workflow does
# (.github/workflows/release.yml), without GitHub Actions. Run it with `make release-windows`:
#   - on Windows, from Git Bash (with the Tauri prerequisites: MSVC Build Tools, WebView2);
#   - on a Mac, after `make release-windows-setup` once: it cross-builds with cargo-xwin (Tauri calls this
#     experimental; test the installer on a real Windows PC or VM before publishing, PUBLISH=0 builds only).
#
#   KEY=path       updater private key (default ~/.tauri/skitchcraft.key); its password is read from
#                  TAURI_SIGNING_PRIVATE_KEY_PASSWORD, on a Mac from the keychain (make release-mac-setup), or asked
#   NOTES=path     release notes shown in the update window (default: the body of the local tag v<version>)
#   PUBLISH=0      build and stop before uploading (any version; otherwise a version is published only once and must
#                  be newer than the release online: make version makes the next one)
#   YES=1          upload without asking
#   CHECK=1        only check that the tools and the key are there, build nothing (make release-all starts with it)
#
# The upload is scripts/release/upload.sh: `make release-windows-upload` runs it alone, without building again.
#
# On Windows, the installer is signed when the AZURE_SIGNING_* variables of scripts/release/windows-signing.sh are set
# (docs/beta.md, step 5). Without them, and always on a Mac, it is not: Windows shows "Windows protected your PC". The
# update bundle is signed with the updater key either way, so the in-app updater accepts it.
#
# Only Windows is built. The new latest.json keeps the previous release's macOS and Linux download links, but the
# in-app updater of those systems sees no update until a release for them is published. When the release online is
# this version without Windows (built by make release-mac), Windows joins it, and latest.json keeps everything.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

MANIFEST_URL=https://skitchcraft.com/download/latest.json
KEY=${KEY:-$HOME/.tauri/skitchcraft.key}
PUBLISH=${PUBLISH:-1}

TARGET=x86_64-pc-windows-msvc
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) cross=0 ;;
  Darwin)
    cross=1
    # Installed by scripts/release/windows-cross-setup.sh. Homebrew's LLVM (clang-cl) and LLD (lld-link) are not on
    # the PATH. MinGW-w64 and nasm build the ffmpeg.exe in the installer (scripts/release/ffmpeg-windows.sh).
    command -v brew >/dev/null || die "Homebrew is needed: run make release-windows-setup"
    PATH="$(brew --prefix lld)/bin:$(brew --prefix llvm)/bin:$PATH"
    for tool in makensis cargo-xwin clang-cl lld-link x86_64-w64-mingw32-gcc nasm; do
      command -v "$tool" >/dev/null || die "$tool is missing: run make release-windows-setup"
    done
    rustup target list --installed | grep -qx "$TARGET" || die "the Rust target $TARGET is missing: run make release-windows-setup"
    # Microsoft's C runtime libraries point to debug files (.pdb) that only Microsoft has: lld-link warns about each
    # (LNK4099, about 100 lines). Harmless; hidden.
    export CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS="${CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS:+$CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS }-C link-arg=/ignore:4099"
    ;;
  *) die "this builds the Windows release: run it on Windows (Git Bash) or on a Mac" ;;
esac
[ -f "$KEY" ] || die "no updater key at $KEY (docs/beta.md, step 2; or set KEY=path)"
[ "${CHECK:-0}" != 1 ] || { echo "Windows build: the tools and the updater key are there."; exit 0; }

conf=app/src-tauri/tauri.conf.json
version=$(node -p "require('./$conf').version")
pubkey=$(node -p "require('./$conf').plugins?.updater?.pubkey ?? ''")
[ -n "$pubkey" ] || die "plugins.updater.pubkey is empty in $conf"
cargo_version=$(sed -n '/^\[workspace.package\]/,/^\[/s/^version = "\(.*\)"/\1/p' Cargo.toml)
npm_version=$(node -p "require('./app/package.json').version")
[ "$cargo_version" = "$version" ] && [ "$npm_version" = "$version" ] ||
  die "versions differ: $conf $version, Cargo.toml $cargo_version, app/package.json $npm_version"

# A version is published only once (scripts/release/check-version.mjs), but windows may join the release online when it
# has no windows build yet: checked now, to fail before the build, and again just before uploading.
if [ "$PUBLISH" = 1 ]; then
  node scripts/release/check-version.mjs "$version" windows || die "$version cannot be published (make version makes a new one; PUBLISH=0 builds without publishing)"
fi

[ -z "$(git status --porcelain)" ] || warn "the working tree has uncommitted changes: they go into the build"
branch=$(git branch --show-current)
[ "$branch" = main ] || warn "building from branch '$branch', not main"

out=target/release-windows/$version
# Work files stay in the repository: node and the Tauri CLI are Windows programs and do not see Git Bash's /tmp.
work=target/release-windows/work
rm -rf "$out" "$work" && mkdir -p "$out/windows" "$work"

# Release notes
notes_file=$work/notes.txt
: > "$notes_file"
if [ -n "${NOTES:-}" ]; then
  cp "$NOTES" "$notes_file"
elif git rev-parse -q --verify "refs/tags/v$version" >/dev/null; then
  git tag -l --format='%(contents:body)' "v$version" > "$notes_file"
fi
[ -s "$notes_file" ] || warn "no release notes (NOTES=path, or a local tag v$version with a message): the update window shows none"

# Updater signing
export TAURI_SIGNING_PRIVATE_KEY
TAURI_SIGNING_PRIVATE_KEY=$(cat "$KEY")
if [ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" ]; then
  # On a Mac, the password saved by scripts/release/mac-setup.sh (keychain item shared with scripts/release/mac.sh)
  if ! { [ "$cross" = 1 ] && TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(security find-generic-password -s skitchcraft-updater-key -w 2>/dev/null); }; then
    read -rsp "Password of $KEY (empty if none): " TAURI_SIGNING_PRIVATE_KEY_PASSWORD; echo
  fi
fi
# The Tauri CLI treats an empty variable as a value: export the password only when there is one.
if [ -n "$TAURI_SIGNING_PRIVATE_KEY_PASSWORD" ]; then export TAURI_SIGNING_PRIVATE_KEY_PASSWORD; else unset TAURI_SIGNING_PRIVATE_KEY_PASSWORD; fi

# Code signing (Microsoft's client only runs on Windows)
signing=()
[ "$cross" = 1 ] || scripts/release/windows-signing.sh "$work/signing"
if [ -f "$work/signing/config.json" ]; then
  signing=(--config "../$work/signing/config.json")
elif [ -z "$(node -p "require('./$conf').bundle?.windows?.signCommand ?? ''")" ]; then
  warn "the installer is not code-signed: Windows warns testers (docs/beta.md, step 5)"
fi

# The ffmpeg.exe that ships next to the app (app/src-tauri/tauri.ffmpeg.conf.json)
scripts/release/ffmpeg-windows.sh

# Build
echo '{"bundle":{"createUpdaterArtifacts":true}}' > "$work/config.json"
if [ "$cross" = 1 ]; then
  echo "Cross-building for Windows (experimental; the first build downloads Microsoft's CRT and Windows SDK)."
  (cd app && npm run tauri -- build --runner cargo-xwin --target "$TARGET" --bundles nsis --config src-tauri/tauri.ffmpeg.conf.json --config "../$work/config.json")
  bundle=${CARGO_TARGET_DIR:-target}/$TARGET/release/bundle
else
  (cd app && npm run tauri -- build --bundles nsis --config src-tauri/tauri.ffmpeg.conf.json --config "../$work/config.json" "${signing[@]}")
  bundle=${CARGO_TARGET_DIR:-target}/release/bundle
fi

# Only this version's installer: the folder keeps those of earlier builds.
cp "$bundle"/nsis/*_"$version"_*-setup.exe "$bundle"/nsis/*_"$version"_*-setup.exe.sig "$out/windows/" ||
  die "no signed installer of $version in $bundle/nsis"
if [ "${#signing[@]}" != 0 ]; then
  for setup in "$out"/windows/*-setup.exe; do
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release/windows-verify.ps1 -Setup "$setup" || die "the code signature is not valid"
  done
fi
# the source code of the ffmpeg inside, offered next to the installer as its license asks
cp target/ffmpeg-windows/dist/source/*-source.tar "$out/windows/"

# Manifest, keeping the other systems' download links of the release online now
previous=$work/previous.json
code=$(curl -sS -o "$previous" -w '%{http_code}' -H 'Cache-Control: no-cache' "$MANIFEST_URL" || true)
case $code in
  200) previous_version=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$previous") ;;
  404) previous_version= ;;
  *) [ "$PUBLISH" != 1 ] || die "cannot read $MANIFEST_URL (HTTP ${code:-error}): its download links must be kept"
     warn "cannot read $MANIFEST_URL: latest.json lists Windows only"; previous_version= ;;
esac
node scripts/release/manifest.mjs "$out/windows" "$version" "$notes_file" ${previous_version:+"$previous"} > "$out/latest.json"
# the notes in every language, uploaded apart from the manifest (scripts/release/notes-i18n.mjs)
node scripts/release/notes-i18n.mjs json "$notes_file" "$version" > "$out/notes.json"
node -e 'const m = require(process.argv[1]); if (!m.platforms["windows-x86_64"]) process.exit(1)' "./$out/latest.json" ||
  die "the update bundle is not signed: latest.json has no Windows entry"

echo
echo "Built SkitchCraft $version in $out:"
ls -lh "$out/windows"
if [ "$previous_version" = "$version" ]; then
  echo "Online now: $version without windows: this build joins it (latest.json keeps its other systems)"
else
  echo "Online now: ${previous_version:-nothing}"
fi
# scripts/release/upload.sh refuses to upload this latest.json once the release online changed (version and date).
if [ -n "$previous_version" ]; then node -p 'const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); `${m.version} ${m.pub_date}`' "$previous"; else echo; fi > "$out/online-at-build"
rm -rf "$work"

[ "$cross" = 0 ] || echo "Cross-built on a Mac: install and start it on a real Windows PC or VM before publishing."
[ "$PUBLISH" = 1 ] || { echo "PUBLISH=0: not uploaded (upload later with make release-windows-upload)."; exit 0; }
scripts/release/upload.sh windows
