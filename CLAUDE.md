# Working rules (humans and agents)

These rules apply to every task in this repository. They replace any older rule in `docs/` that says otherwise.

## Commits

- Work on a feature branch, never on `main`.
- Commit work in progress often (small `wip:` commits are fine) and push, so no work is lost.
- At the end of the task, rebase the branch into a clean history: a few meaningful
  [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `i18n:`…), then push with
  `git push --force-with-lease`. Only rewrite your own feature branch, never a shared one.
- A plain `git pull` fails on a branch rewritten that way: use `make pull` (it keeps the old local branch as
  `pull-backup/<branch>/<time>` and deletes branches and backups once their PR is merged).
- Stage files by name; do not commit secrets or local files.

## Spelling

- Use American English everywhere: interface text, site, docs, comments and names (`color`, `center`, `gray`, `license`,
  `canceled`).
- Exceptions, kept because stored data or other programs use them: the status and error code `cancelled`, the URL
  `/account/cancelled`, and the storage key `skitch.customColours`.

## Translations

- Every user-visible string goes through `t('English text')`.
- Add a proper translation of each new string to **every** file of `app/src/i18n/locales/` (a test checks that all
  files have the same keys). Translate for real; do not copy the English text.
- Put the translations in their own commit (`i18n: …`), separate from the code change.
- Remove keys that the code no longer uses.

## Before committing the final history

- `cd app && npx tsc --noEmit && npx vitest run`
- When Rust changed: `cargo fmt` on the files you touched, `cargo clippy -- -D warnings` and `cargo test` for the crates
  you touched.
- Keep `CARGO_TARGET_DIR` outside the repository or under the ignored `target/`.
