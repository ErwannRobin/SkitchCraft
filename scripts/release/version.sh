#!/usr/bin/env bash
# Makes a new version: sets it everywhere the app keeps it and commits the change. Run it with `make version`.
#
#   make version              next patch version (0.1.0 -> 0.1.1)
#   make version V=minor      next minor version (0.1.3 -> 0.2.0); V=major: 0.4.2 -> 1.0.0
#   make version V=0.3.0      this version
#   COMMIT=0 make version     change the files, do not commit
#
# The new version must be newer than the current one and than the release online, and never published before
# (scripts/release/check-version.mjs): a version is published only once.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

conf=app/src-tauri/tauri.conf.json
current=$(node -p "require('./$conf').version")
cargo_version=$(sed -n '/^\[workspace.package\]/,/^\[/s/^version = "\(.*\)"/\1/p' Cargo.toml)
npm_version=$(node -p "require('./app/package.json').version")
[ "$cargo_version" = "$current" ] && [ "$npm_version" = "$current" ] ||
  die "versions differ: $conf $current, Cargo.toml $cargo_version, app/package.json $npm_version"

IFS=. read -r major minor patch <<<"$current"
case "${V:-patch}" in
  patch) new=$major.$minor.$((patch + 1)) ;;
  minor) new=$major.$((minor + 1)).0 ;;
  major) new=$((major + 1)).0.0 ;;
  *) new=${V#v} ;;
esac

[[ "$new" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] ||
  die "$new is not a version like 1.2.3 (plain numbers: the Windows installer rejects suffixes such as -beta.1)"
[ "$(printf '%s\n%s\n' "$current" "$new" | sort -V | tail -1)" = "$new" ] && [ "$new" != "$current" ] ||
  die "$new is not newer than the current version $current"

status=0
node scripts/release/check-version.mjs "$new" || status=$?
case $status in
  0) ;;
  2) warn "could not check the versions online: make release-mac, release-windows and release-linux check again before uploading" ;;
  *) exit 1 ;;
esac

# Files that hold the version. The internal crates' path dependencies carry it too (`version = "x", path = …`).
crates=$(grep -lE '^sc-[a-z-]+ = \{ version = "[^"]+", path = ' app/src-tauri/Cargo.toml crates/*/Cargo.toml || true)
files=("$conf" Cargo.toml Cargo.lock app/package.json app/package-lock.json $crates)
if [ "${COMMIT:-1}" = 1 ] && [ -n "$(git status --porcelain -- "${files[@]}")" ]; then
  die "uncommitted changes in the version files (they would go into the version commit):
$(git status --short -- "${files[@]}")"
fi

# JSON: only the version lines change, the formatting stays. package-lock.json holds it twice (the root and packages."").
node - "$current" "$new" "$conf" app/package.json app/package-lock.json <<'EOF'
const fs = require("fs");
const [current, next, ...files] = process.argv.slice(2);
const line = new RegExp(`^(\\s*"version": )"${current.replaceAll(".", "\\.")}"`, "m");
for (const file of files) {
  let text = fs.readFileSync(file, "utf8");
  const count = file.endsWith("package-lock.json") ? 2 : 1;
  for (let i = 0; i < count; i++) {
    if (!line.test(text)) { console.error(`error: no "version": "${current}" in ${file}`); process.exit(1); }
    text = text.replace(line, `$1"${next}"`);
  }
  if (JSON.parse(text).version !== next) { console.error(`error: ${file} still has another version`); process.exit(1); }
  fs.writeFileSync(file, text);
}
EOF
sed -i.bak "/^\[workspace.package\]/,/^\[/s/^version = \"$current\"/version = \"$new\"/" Cargo.toml
for f in $crates; do
  sed -i.bak -E "s/^(sc-[a-z-]+ = \{ version = )\"[^\"]+\"(, path = )/\1\"$new\"\2/" "$f"
done
rm -f Cargo.toml.bak $(for f in $crates; do echo "$f.bak"; done)
# Cargo.lock: the workspace crates are the packages without a `source` (cargo would need the network or a full cache).
node - "$current" "$new" <<'EOF'
const fs = require("fs");
const [current, next] = process.argv.slice(2);
const blocks = fs.readFileSync("Cargo.lock", "utf8").split("\n[[package]]\n");
let changed = 0;
const out = blocks.map((b, i) => {
  if (i === 0 || /^source = /m.test(b) || !b.includes(`\nversion = "${current}"\n`)) return b;
  changed++;
  return b.replace(`\nversion = "${current}"\n`, `\nversion = "${next}"\n`);
});
if (changed === 0) { console.error(`error: no workspace crate at ${current} in Cargo.lock`); process.exit(1); }
fs.writeFileSync("Cargo.lock", out.join("\n[[package]]\n"));
EOF

[ "$(sed -n '/^\[workspace.package\]/,/^\[/s/^version = "\(.*\)"/\1/p' Cargo.toml)" = "$new" ] || die "Cargo.toml was not updated"
git --no-pager diff --stat -- "${files[@]}"

if [ "${COMMIT:-1}" = 1 ]; then
  git commit --quiet -m "chore(release): $new" -- "${files[@]}"
  echo "Committed: chore(release): $new"
fi

cat <<EOF

SkitchCraft is now $new (was $current). Next:
  1. Release notes, in a local tag (push it only after the make release-* uploads, or it starts the Release workflow):
       make release-notes            drafts them from the commits into target/release-notes/v$new.md; edit it, then
       TAG=1 make release-notes      tags v$new with them
  2. Build and publish, one system per command; each joins the release online and asks before uploading:
       make release-mac              macOS, on a Mac (once: make release-mac-setup)
       make release-windows          Windows, in Git Bash on Windows, or on a Mac (once: make release-windows-setup)
       make release-linux            Linux x86_64, on Linux, or on a Mac in Docker (once: make release-linux-setup)
       make release-linux-arm64      Linux ARM64, the same way (once: make release-linux-arm64-setup)
     or all four in a row, on a Mac:
       make release-all
  3. Mac App Store, apart (docs/app-store.md):
       APPLE_TEAM_ID=... PROFILE=... BUILD=1 make release-mac-appstore
EOF
