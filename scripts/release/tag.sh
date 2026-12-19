#!/usr/bin/env bash
# Pushes this version's tag to GitHub once its release is online, makes its GitHub release, and opens a pull request
# that brings its version commit to main when main does not have it yet, merged at once when it changes only the
# version. Run it with `make release-tag`; `make release-all` runs it last.
#
# Only the tag is pushed, never main: main changes through the pull request. The tag is the local one made by
# `TAG=1 make release-notes`. Pushed before the release is online, it would make the Release workflow build and publish
# every system (docs/beta.md), so it is refused then.
#
#   REMOTE=upstream make release-tag    another remote than origin
#   DRY=1 make release-tag              say what it would push, open and merge, change nothing
#   MERGE=0 make release-tag            open the version pull request, do not merge it
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
# Runs a command that changes GitHub, or only shows it with DRY=1
act() { if [ "${DRY:-0}" = 1 ]; then echo "would run: $*"; else "$@"; fi; }

conf=app/src-tauri/tauri.conf.json
version=$(node -p "require('./$conf').version")
tag=v$version
remote=${REMOTE:-origin}

git rev-parse -q --verify "refs/tags/$tag" >/dev/null || die "no local tag $tag: make it with TAG=1 make release-notes"
commit=$(git rev-parse "$tag^{commit}")
tagged=$(git show "$commit:$conf" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).version)')
[ "$tagged" = "$version" ] || die "$tag is on a commit of version $tagged, not $version"

# 3: already published (scripts/release/check-version.mjs), the only state in which the tag may go
status=0
node scripts/release/check-version.mjs "$version" >/dev/null 2>&1 || status=$?
case $status in
  3) ;;
  2) die "could not read the release online; try again" ;;
  *) die "$version is not online yet: pushed now, $tag would make the Release workflow build and publish it. Run the make release-* uploads first." ;;
esac

local_tag=$(git rev-parse "refs/tags/$tag")
remote_tag=$(git ls-remote "$remote" "refs/tags/$tag" | cut -f1)
if [ -z "$remote_tag" ]; then
  act git push --quiet "$remote" "refs/tags/$tag:refs/tags/$tag"
  echo "Pushed $tag (the Release workflow sees $version online and does nothing)."
elif [ "$remote_tag" = "$local_tag" ]; then
  echo "$tag is already on $remote."
else
  die "$remote has another $tag: left as it is"
fi

if ! command -v gh >/dev/null; then
  echo "gh is not installed: make the GitHub release of $tag, and a pull request bringing $version to main, by hand."
  exit 0
fi

# The GitHub release of the tag: its title, its English notes (the tag message holds them before the first
# `--- <code>` translation, scripts/release/notes.sh) and the download links of skitchcraft.com (no files: the
# installers are served from there)
if gh release view "$tag" >/dev/null 2>&1; then
  echo "The GitHub release $tag exists."
else
  title=$(git tag -l --format='%(contents:subject)' "$tag")
  notes=$(git tag -l --format='%(contents:body)' "$tag" | sed '/^--- [A-Za-z-]*$/,$d')
  d=https://skitchcraft.com/download
  downloads="## Download
- macOS: [SkitchCraft.dmg]($d/macos?src=github)
- Windows: [SkitchCraft-setup.exe]($d/windows?src=github)
- Linux:
  - x86_64: [AppImage]($d/linux?src=github) · [.deb]($d/linux-deb?src=github) · [.rpm]($d/linux-rpm?src=github) · [Flatpak]($d/linux-flatpak?src=github)
  - ARM64: [AppImage]($d/linux-arm64?src=github) · [.deb]($d/linux-arm64-deb?src=github) · [.rpm]($d/linux-arm64-rpm?src=github) · [Flatpak]($d/linux-arm64-flatpak?src=github)
  * not sure which one to choose? Find out [here](https://skitchcraft.com/linux?src=github)"
  act gh release create "$tag" --verify-tag --title "${title:-SkitchCraft $version}" --notes "${notes:+$notes

}$downloads" || die "could not make the GitHub release of $tag"
fi

# main may hold the version through another commit (a rebased or squashed pull request): compare versions, not commits
git fetch --quiet "$remote" main
on_main=$(git show "$remote/main:$conf" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).version)')
if node -e 'const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number));
  const order = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  process.exit(order >= 0 ? 0 : 1);' "$on_main" "$version"; then
  echo "main is at $on_main: no version pull request needed."
  exit 0
fi

branch=chore/release-$version
url=$(gh pr list --head "$branch" --state open --json url --jq '.[0].url // ""')
if [ -z "$url" ]; then
  act git push --quiet "$remote" "$commit:refs/heads/$branch" || die "could not push $branch"
  body="Brings the version commit of \`$tag\` (released and tagged) to \`main\`, so the next \`make version\` starts from $version.

Merged with a merge commit by \`make release-tag\` when it changes only the files of \`make version\`, so that \`$tag\` stays on \`main\`'s history."
  if [ "${DRY:-0}" = 1 ]; then
    act gh pr create --base main --head "$branch" --title "chore(release): $version" --body "$body"
    url="(the new pull request)"
  else
    url=$(gh pr create --base main --head "$branch" --title "chore(release): $version" --body "$body")
  fi
fi
echo "Pull request for the $version commit: $url"

# Merged without a review only when it holds nothing but the version (the files of make version): anything else under
# the tag waits for one. MERGE=0: never merge.
others=$(git diff --name-only "$(git merge-base "$commit" "$remote/main")" "$commit" |
  grep -vE '^(Cargo\.(toml|lock)|app/package(-lock)?\.json|app/src-tauri/(tauri\.conf\.json|Cargo\.toml)|crates/[^/]+/Cargo\.toml)$' || true)
if [ "${MERGE:-1}" = 0 ]; then
  echo "Left open (MERGE=0): merge it with a merge commit."
elif [ -n "$others" ]; then
  echo "Left open for a review: besides the version, it changes:"
  echo "$others" | sed 's/^/  /'
else
  act gh pr merge "$url" --merge --subject "chore(release): $version" || die "could not merge $url: merge it with a merge commit"
  echo "Merged: main is at $version (make pull brings it here)."
fi
