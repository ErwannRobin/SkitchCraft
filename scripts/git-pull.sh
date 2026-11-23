#!/usr/bin/env bash
# `make pull`: updates the current branch from origin, even when the remote branch was rewritten
# (squashed or rebased, then pushed with --force-with-lease), where a plain `git pull` fails.
#
#   - fast-forward when possible;
#   - when the remote history was rewritten, the local branch is renamed to
#     pull-backup/<branch>/<timestamp> (nothing is lost) and <branch> is checked out again from origin;
#   - when the current branch's PR is merged, switches to main and deletes the branch;
#   - then deletes local branches whose remote branch is gone and whose PR is merged, and the backups
#     of merged branches (`make prune` runs this step only).
#
# A branch (or backup) counts as merged when merging it into origin/main would change nothing, or, with the
# GitHub CLI (gh) installed and logged in, when a merged PR contains it. Branches with unmerged changes are kept.
# DRY_RUN=1 lists the branches that would be deleted, without updating or deleting anything.
set -euo pipefail

REMOTE="${REMOTE:-origin}"
MAIN="${MAIN:-main}"
BACKUP_PREFIX="pull-backup"
DRY_RUN="${DRY_RUN:-0}"
DELETED_MERGED="" # "branch sha" lines of the branches deleted as merged during this run

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m%s\033[0m\n' "$*" >&2; }
dirty() { ! git diff --quiet || ! git diff --cached --quiet; }
ancestor() { git merge-base --is-ancestor "$1" "$2" 2>/dev/null; }

# Merged PRs, one "headRefName number headRefOid" per line (empty without gh).
MERGED_PRS=""
HAVE_GH=0
load_merged_prs() {
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if MERGED_PRS="$(gh pr list --state merged --limit 1000 --json number,headRefName,headRefOid \
      --jq '.[] | "\(.headRefName) \(.number) \(.headRefOid)"' 2>/dev/null)"; then
      HAVE_GH=1
      return
    fi
  fi
  warn "gh is not available or not logged in: merged branches are detected from their content only."
}

# True when everything in commit $1 is already in main (a squash merge included): merging it changes nothing.
in_main() {
  local merged
  ancestor "$1" "$REMOTE/$MAIN" && return 0
  merged="$(git merge-tree --write-tree "$REMOTE/$MAIN" "$1" 2>/dev/null)" || return 1
  [ "${merged%%$'\n'*}" = "$(git rev-parse "$REMOTE/$MAIN^{tree}")" ]
}

# True when the work on local branch $1 is merged: contained in main, or contained in the head of a merged PR.
branch_merged() {
  local branch="$1" tip number oid
  tip="$(git rev-parse "refs/heads/$branch")"
  in_main "$tip" && return 0
  [ "$HAVE_GH" = 1 ] || return 1
  while read -r number oid; do
    [ -n "$number" ] || continue
    [ "$oid" = "$tip" ] && return 0
    git cat-file -e "$oid^{commit}" 2>/dev/null || git fetch -q "$REMOTE" "refs/pull/$number/head" 2>/dev/null || continue
    ancestor "$tip" "$oid" && return 0
  done <<<"$(printf '%s\n' "$MERGED_PRS" | awk -v b="$branch" '$1 == b { print $2, $3 }')"
  return 1
}

# Merged heads of branch name $1, one commit per line: tips deleted as merged in this run, heads of merged PRs.
merged_heads() {
  printf '%s\n' "$DELETED_MERGED" | awk -v b="$1" '$1 == b { print $2 }'
  printf '%s\n' "$MERGED_PRS" | awk -v b="$1" '$1 == b { print $3 }'
}

# True when backup $1 holds nothing unmerged: its content is in main, or equals a merged head of branch $2.
backup_merged() {
  local backup="$1" original="$2" tree sha
  in_main "refs/heads/$backup" && return 0
  tree="$(git rev-parse "refs/heads/$backup^{tree}")"
  while read -r sha; do
    [ -n "$sha" ] || continue
    [ "$(git rev-parse -q --verify "$sha^{tree}" 2>/dev/null)" = "$tree" ] && return 0
  done <<<"$(merged_heads "$original")"
  return 1
}

delete_branch() {
  local sha
  sha="$(git rev-parse "refs/heads/$1")"
  if [ "$DRY_RUN" = 1 ]; then
    echo "  would delete $1 (at ${sha:0:7})"
  elif git branch -D "$1" >/dev/null 2>&1; then
    echo "  deleted $1 (was ${sha:0:7})"
  else
    warn "  kept $1: could not delete it (checked out in another worktree?)"
    return
  fi
  DELETED_MERGED="$DELETED_MERGED$1 $sha"$'\n'
}

# Fast-forwards local main without checking it out (no-op when it is checked out somewhere or diverged).
update_main() {
  git show-ref --verify --quiet "refs/heads/$MAIN" || return 0
  git fetch -q . "$REMOTE/$MAIN:$MAIN" 2>/dev/null || true
}

prune() {
  local current="$1" branch track original
  bold "Deleting merged branches"
  # Branches whose remote branch is gone (deleted after the merge).
  while read -r branch track; do
    [ "$track" = "[gone]" ] || continue
    [ "$branch" = "$current" ] || [ "$branch" = "$MAIN" ] && continue
    if branch_merged "$branch"; then
      delete_branch "$branch"
    else
      echo "  kept $branch: remote branch gone but no merged PR contains it"
    fi
  done <<<"$(git for-each-ref --format='%(refname:short) %(upstream:track)' refs/heads/)"

  # Backups made by `make pull`, once their branch is merged and deleted locally.
  while read -r branch; do
    [ -n "$branch" ] && [ "$branch" != "$current" ] || continue
    original="${branch#"$BACKUP_PREFIX"/}"
    original="${original%/*}"
    # Still there (in a dry run: and not about to be deleted): wait for its merge.
    if git show-ref --verify --quiet "refs/heads/$original" &&
      ! printf '%s\n' "$DELETED_MERGED" | awk -v b="$original" '$1 == b { f = 1 } END { exit !f }'; then
      continue
    fi
    if backup_merged "$branch" "$original"; then
      delete_branch "$branch"
    else
      echo "  kept $branch: it has changes that are not merged (git diff $REMOTE/$MAIN $branch)"
    fi
  done <<<"$(git for-each-ref --format='%(refname:short)' "refs/heads/$BACKUP_PREFIX/")"
}

pull_current() {
  local current="$1" upstream backup
  if [ "$DRY_RUN" = 1 ]; then
    echo "DRY_RUN: $current is not updated."
    return
  fi
  if [ "$current" = "$MAIN" ]; then
    git merge --ff-only "$REMOTE/$MAIN"
    return
  fi
  update_main

  if ! git show-ref --verify --quiet "refs/remotes/$REMOTE/$current"; then
    if branch_merged "$current"; then
      if dirty; then
        warn "$current is merged but there are uncommitted changes: commit or stash them, then run make pull again."
        exit 1
      fi
      bold "$current is merged: switching to $MAIN"
      git switch -q "$MAIN"
      git merge -q --ff-only "$REMOTE/$MAIN"
      delete_branch "$current"
      CURRENT="$MAIN"
    else
      echo "$current has no branch on $REMOTE and has changes that are not in $MAIN (not pushed yet?): nothing to pull."
    fi
    return
  fi

  upstream="$REMOTE/$current"
  if [ "$(git rev-parse HEAD)" = "$(git rev-parse "$upstream")" ]; then
    echo "$current is up to date."
  elif ancestor HEAD "$upstream"; then
    git merge --ff-only "$upstream"
  elif ancestor "$upstream" HEAD; then
    echo "$current is ahead of $upstream: push it."
  else
    if dirty; then
      warn "$upstream was rewritten and there are uncommitted changes: commit or stash them, then run make pull again."
      exit 1
    fi
    bold "$upstream was rewritten: keeping the local branch as a backup"
    backup="$BACKUP_PREFIX/$current/$(date +%Y%m%d-%H%M%S)"
    git branch -m "$current" "$backup"
    # The renamed branch inherits the upstream: drop it so a push from the backup cannot overwrite the branch.
    git branch --unset-upstream "$backup" 2>/dev/null || true
    if ! git switch -q -c "$current" --track "$upstream"; then
      git branch -m "$backup" "$current"
      git branch -q --set-upstream-to="$upstream" "$current"
      warn "Could not check out $upstream (untracked files in the way?); $current is unchanged."
      exit 1
    fi
    echo "  $current now matches $upstream; the old local history is in $backup"
    if git diff --quiet "$backup" HEAD; then
      echo "  (same content as the backup)"
    else
      echo "  Changes from the backup to the new branch:"
      git --no-pager diff --stat "$backup" HEAD | sed 's/^/    /'
    fi
  fi
}

CURRENT="$(git symbolic-ref --quiet --short HEAD)" || { warn "Detached HEAD: check out a branch first."; exit 1; }
git fetch --prune "$REMOTE"
load_merged_prs
[ "${1:-}" = "--prune-only" ] || pull_current "$CURRENT"
prune "$CURRENT"
