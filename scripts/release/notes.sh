#!/usr/bin/env bash
# Drafts the release notes of the current version from the commits since the previous release tag. Run it with
# `make release-notes`.
#
#   make release-notes            writes target/release-notes/v<version>.md and prints it
#   AI=0 make release-notes       plain list of the feat/fix commits, without Claude
#   TAG=1 make release-notes      creates the local tag v<version> with the notes as its body (the file is reused when
#                                 it exists, so edit it first); FORCE=1 replaces an existing local tag
#   FROM=v0.1.2 make release-notes  start from this ref instead of the previous tag
#
# The notes are what the app shows in its update window and in Help ▸ Release Notes: one line per change a user can
# see, written for users, not commit subjects. Each line is an emoji that says what kind of change it is, a short title,
# and indented lines below it with the details (what it means for the user), which the app opens on a click:
#
#   - ✨ Blur faces in one click
#     Select a face and press B: it is hidden before you share the picture.
#   - 🐛 Fixed: arrows were hard to see on dark pictures
#
# Emojis: ✨ new, ⚡ faster, 🎨 look and feel, 🧭 easier to use, 🌍 languages, ♿ accessibility, 🔒 privacy and
# security, 🐛 fixed. With Claude Code installed (`claude`), the commits are rewritten that way; without it, or with
# AI=0, the draft keeps the feat and fix commits that users can see, as titles only. Read and edit it before tagging.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

version=$(node -p "require('./app/src-tauri/tauri.conf.json').version")
tag=v$version
out=target/release-notes/$tag.md

# Previous release: the newest v* tag reachable from HEAD, other than this version's own tag.
from=${FROM:-$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude "$tag" HEAD 2>/dev/null || true)}
[ -n "$from" ] || die "no previous release tag (v*) before HEAD: give one with FROM=ref"
git rev-parse --verify --quiet "$from^{commit}" >/dev/null || die "unknown ref $from"

# Scopes and types that users never see: the release scripts, the site and its admin page, the build, docs, tests.
internal='^(chore|docs|test|tests|ci|build|style|refactor|i18n|wip)(\(|!?:)|^[a-z]+\((release|site|admin|build|ci|promo|dev|deps)\)!?:|^Merge '

plain_notes() {
  git log --no-merges --reverse --format='%s' "$from..HEAD" | grep -Ev "$internal" | while IFS= read -r subject; do
    text=$(sed -E 's/^[a-z]+(\([^)]*\))?!?: *//; s/ *\(#[0-9]+\)$//' <<<"$subject")
    text="$(tr '[:lower:]' '[:upper:]' <<<"${text:0:1}")${text:1}"
    case $subject in
      fix*) echo "- 🐛 Fixed: $text" ;;
      perf*) echo "- ⚡ $text" ;;
      *) echo "- ✨ $text" ;;
    esac
  done
}

ai_notes() {
  local examples commits
  examples=$(for t in $(git tag -l 'v[0-9]*' --sort=-v:refname | grep -vx "$tag" | head -3); do
    echo "## $t"; git tag -l --format='%(contents:body)' "$t"; done)
  commits=$(git log --no-merges --reverse --format='### %s%n%b' "$from..HEAD")
  claude -p --output-format text <<PROMPT
Write the release notes of SkitchCraft $version, a desktop image viewer and annotation app. The app shows them to users
in its update window.

Format, exactly:
- ✨ Short title of the change
  One or two sentences of details: what the user can now do, or what no longer gets in their way, and where to find it.

Rules:
- Output only the list: one "- " line per change, then its details indented by two spaces. Nothing before or after it,
  no heading, no bold, no links.
- Start each title with one emoji that says what kind of change it is:
  ✨ new feature, ⚡ faster or lighter, 🎨 look and feel, 🧭 easier to use, 🌍 languages, ♿ accessibility,
  🔒 privacy and security, 🐛 fixed (its title starts with "Fixed: ").
- The title is the summary: at most about 8 words, what changed from the user's point of view.
- The details say the impact for the user: why it matters to them, when they would notice it, how to use it. Name
  menus, keys (⌘, ⇧, ⌥) and settings as the app shows them. A small fix needs no details.
- Only changes a user can see or feel. Leave out the release scripts, the build, the website, the admin page, CI,
  translations-only commits, refactors and tests. Never name code, files, crates or libraries.
- Plain, concrete English, present tense. Most important changes first, fixes last.
- Merge related commits into one line. Never invent anything that is not in the commits.
- If nothing is user-visible, output a single line: "- 🧹 Small fixes and improvements."

Previous releases (their wording; older ones may predate this format, follow the format above):
$examples

Commits since $from (subject, then body):
$commits
PROMPT
}

if [ "${TAG:-0}" = 1 ] && [ -s "$out" ]; then
  echo "Using $out (delete it to draft again)"
else
  mkdir -p "$(dirname "$out")"
  notes=""
  if [ "${AI:-1}" = 1 ]; then
    if command -v claude >/dev/null; then
      echo "Drafting the notes of $version from $from..HEAD with Claude…" >&2
      notes=$(ai_notes) || { warn "claude failed: plain list instead"; notes=""; }
      notes=$(sed -n '/^- /,$p' <<<"$notes")
    else
      warn "claude (Claude Code) not found: plain list of the commits instead (AI=0 hides this warning)"
    fi
  fi
  [ -n "$notes" ] || notes=$(plain_notes)
  [ -n "$notes" ] || notes="- 🧹 Small fixes and improvements."
  printf '%s\n' "$notes" > "$out"
  echo "Release notes of $version ($from..HEAD) in $out:"
  echo
  cat "$out"
  echo
fi

if [ "${TAG:-0}" = 1 ]; then
  if git rev-parse --verify --quiet "refs/tags/$tag" >/dev/null; then
    [ "${FORCE:-0}" = 1 ] || die "the tag $tag exists: FORCE=1 replaces it (local only, never once pushed)"
    force=-f
  fi
  git tag ${force:-} -a "$tag" -F - <<<"SkitchCraft $version

$(cat "$out")"
  echo "Tagged $tag (local). Next: make release-mac / release-windows / release-linux / release-linux-arm64, or make release-all"
else
  echo "Edit it if needed, then tag it: TAG=1 make release-notes  (or NOTES=$out make release-mac)"
fi
