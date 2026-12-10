#!/usr/bin/env bash
# Drafts the release notes of the current version from the commits since the previous release tag. Run it with
# `make release-notes`.
#
#   make release-notes            writes target/release-notes/v<version>.md and prints it
#   AI=0 make release-notes       plain list of the feat/fix commits, without an AI model
#   CLAUDE_MODEL=opus make release-notes  another Claude model than Sonnet (see below)
#   AI_CMD="llm -m gpt-4o" make release-notes  another AI model than Claude (same as --ai CMD, see below)
#   TRANSLATE=1 make release-notes  translates the notes (the file is reused when it exists, so edit it first) into
#                                 every interface language of the app, in target/release-notes/v<version>/<code>.md
#   TAG=1 make release-notes      translates them when the English changed, then creates the local tag v<version> with
#                                 the notes and their translations as its body (target/release-notes/v<version>.all.md);
#                                 FORCE=1 replaces an existing local tag
#   FROM=v0.1.2 make release-notes  start from this ref instead of the previous tag
#   V=0.1.3 TRANSLATE=1 make release-notes  a version already published: its notes online are the English (none are
#                                 drafted), translated; then make release-notes-upload V=0.1.3 publishes them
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
# security, 🐛 fixed. With the AI model's command installed, the commits are rewritten that way; without it, or with
# AI=0, the draft keeps the feat and fix commits that users can see, as titles only. Read and edit it before tagging.
#
# AI model: --ai CMD (or AI_CMD=CMD), default "claude" (Claude Code: claude -p --output-format text --model sonnet, where
# CLAUDE_MODEL=opus or any other model name of Claude Code replaces sonnet). Any other value is
# a shell command that reads the prompt on its standard input and prints the answer on its standard output, for example
# --ai "llm -m gpt-4o" or --ai "ollama run llama3.1". The same model drafts and translates the notes.
#
# The English notes are translated into every interface language by the AI model (scripts/release/notes-i18n.mjs),
# with the app's own words for its menus and settings. The tag holds the English, then a "--- <code>" section per language. The
# release uploads them as notes/<version>.json, apart from latest.json (which keeps the English): the app shows the notes
# in its language, or the English when a translation is missing (AI=0, or one that failed). They can be translated or
# fixed after the release: edit target/release-notes/v<version>.all.md, then make release-notes-upload.
set -euo pipefail

cd "$(dirname "$0")/../.."
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

ai_cmd=${AI_CMD:-claude}
while [ $# -gt 0 ]; do
  case $1 in
    --ai) [ $# -ge 2 ] && [ -n "$2" ] || die "--ai needs a command"; ai_cmd=$2; shift 2 ;;
    --ai=?*) ai_cmd=${1#--ai=}; shift ;;
    -h | --help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument $1 (--ai CMD, --help)" ;;
  esac
done
[ "$ai_cmd" != claude ] || ai_cmd="claude -p --output-format text --model ${CLAUDE_MODEL:-sonnet}"
read -r ai_bin _ <<<"$ai_cmd"
# Runs the AI model: the prompt on stdin, the answer on stdout.
ai() { bash -c "$ai_cmd"; }
has_ai() { command -v "$ai_bin" >/dev/null; }

current=$(node -p "require('./app/src-tauri/tauri.conf.json').version")
version=${V:-$current}
version=${version#v}
tag=v$version
out=target/release-notes/$tag.md

# Another version than the app's: one already published, whose notes online are the English to translate.
if [ "$version" != "$current" ]; then
  [ "${TAG:-0}" != 1 ] || die "V=$version is not the app's version ($current): its notes are published with make release-notes-upload V=$version"
  if [ ! -s "$out" ]; then
    mkdir -p "$(dirname "$out")"
    node --input-type=module - "$version" > "$out" <<'EOF' || { rm -f "$out"; die "no published notes of $version (skitchcraft.com/download/releases.json)"; }
const version = process.argv[2];
const r = await fetch("https://skitchcraft.com/download/releases.json", { headers: { "Cache-Control": "no-cache" } });
if (!r.ok) throw new Error(`HTTP ${r.status}`);
const release = (await r.json()).releases.find((x) => x.version === version);
if (!release?.notes) process.exit(1);
console.log(release.notes);
EOF
    echo "The published notes of $version in $out: edit them if needed (the English is published again with them)."
  fi
  TRANSLATE=${TRANSLATE:-0}
  [ "$TRANSLATE" = 1 ] || { echo "Translate them: V=$version TRANSLATE=1 make release-notes"; exit 0; }
fi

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
  ai <<PROMPT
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

# Translations: target/release-notes/v<version>/<code>.md, one per interface language, made by the AI model from the
# English notes and checked (same lines, same emojis: scripts/release/notes-i18n.mjs). source.md is the English they
# come from: once the English is edited, they are made again.
translate_one() {
  local code=$1 file=$i18n_dir/$1.md tries=0 text
  while [ $tries -lt 2 ]; do
    tries=$((tries + 1))
    text=$(node scripts/release/notes-i18n.mjs prompt "$code" "$out" | ai 2>/dev/null) || continue
    sed -n '/^[-*•] /,$p' <<<"$text" > "$file.new"
    if node scripts/release/notes-i18n.mjs check "$out" "$file.new" 2>"$file.why"; then
      mv "$file.new" "$file"; rm -f "$file.why"; return 0
    fi
  done
  warn "$code: no good translation ($(cat "$file.why" 2>/dev/null)): the app shows the English notes in that language"
  rm -f "$file.new" "$file.why" "$file"
}

translate() {
  if [ "${AI:-1}" != 1 ]; then warn "AI=0: no translations, the app shows the English notes in every language"; return; fi
  if ! has_ai; then warn "$ai_bin not found: no translations, the app shows the English notes"; return; fi
  mkdir -p "$i18n_dir"
  if [ "${TRANSLATE:-0}" != 1 ] && cmp -s "$out" "$i18n_dir/source.md"; then
    echo "Translations up to date in $i18n_dir/ (TRANSLATE=1 makes them again)"
    return
  fi
  rm -f "$i18n_dir"/*.md
  local codes code n=0
  codes=$(node scripts/release/notes-i18n.mjs languages)
  echo "Translating the notes into $(wc -w <<<"$codes" | tr -d ' ') languages with ${ai_bin}…" >&2
  # a few at a time (macOS bash 3.2 has no wait -n: in groups)
  for code in $codes; do
    translate_one "$code" &
    n=$((n + 1))
    [ $((n % 5)) -ne 0 ] || wait
  done
  wait
  cp "$out" "$i18n_dir/source.md"
}

i18n_dir=target/release-notes/$tag
all=target/release-notes/$tag.all.md

if { [ "${TAG:-0}" = 1 ] || [ "${TRANSLATE:-0}" = 1 ]; } && [ -s "$out" ]; then
  echo "Using $out (delete it to draft again)"
else
  # Previous release: the newest v* tag reachable from HEAD, other than this version's own tag.
  from=${FROM:-$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude "$tag" HEAD 2>/dev/null || true)}
  [ -n "$from" ] || die "no previous release tag (v*) before HEAD: give one with FROM=ref"
  git rev-parse --verify --quiet "$from^{commit}" >/dev/null || die "unknown ref $from"
  mkdir -p "$(dirname "$out")"
  notes=""
  if [ "${AI:-1}" = 1 ]; then
    if has_ai; then
      echo "Drafting the notes of $version from $from..HEAD with ${ai_bin}…" >&2
      notes=$(ai_notes) || { warn "$ai_bin failed: plain list instead"; notes=""; }
      notes=$(sed -n '/^- /,$p' <<<"$notes")
    else
      warn "$ai_bin not found: plain list of the commits instead (AI=0 hides this warning)"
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

if [ "${TAG:-0}" = 1 ] || [ "${TRANSLATE:-0}" = 1 ]; then
  translate
  node scripts/release/notes-i18n.mjs join "$out" "$i18n_dir" > "$all"
  langs=$(sed -n 's/^--- //p' "$all" | tr '\n' ' ')
  echo "English notes and translations (${langs:-none}) in $all"
fi

if [ "${TAG:-0}" = 1 ]; then
  if git rev-parse --verify --quiet "refs/tags/$tag" >/dev/null; then
    [ "${FORCE:-0}" = 1 ] || die "the tag $tag exists: FORCE=1 replaces it (local only, never once pushed)"
    force=-f
  fi
  git tag ${force:-} -a "$tag" -F - <<<"SkitchCraft $version

$(cat "$all")"
  echo "Tagged $tag (local). Next: make release-mac / release-windows / release-linux / release-linux-arm64, or make release-all"
elif [ "$version" != "$current" ]; then
  echo "Read them, edit a language in $i18n_dir/<code>.md if needed, then publish them: make release-notes-upload V=$version"
elif [ "${TRANSLATE:-0}" = 1 ]; then
  echo "Read them, edit a language in $i18n_dir/<code>.md if needed, then tag: TAG=1 make release-notes"
else
  echo "Edit it if needed, then translate and tag it: TAG=1 make release-notes  (TRANSLATE=1: translate only, to read first)"
fi
