## What and why

<!-- What does this change do, and why? Link the issue: "Fixes #123". -->

## How to test

<!-- Steps a reviewer can follow to see the change working. -->

## Screenshots

<!-- For any visible change: before and after. Delete this section otherwise. -->

## Checklist

- [ ] `make check` passes.
- [ ] Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `i18n:`…).
- [ ] New user-visible text goes through `t('…')`, with a real translation in every file of `app/src/i18n/locales/`, in its own `i18n:` commit.
- [ ] Rust changes: `cargo fmt`, `cargo clippy -- -D warnings` and `cargo test` pass for the crates I touched.
- [ ] I have read the [Code of Conduct](https://github.com/ErwannRobin/SkitchCraft/blob/main/CODE_OF_CONDUCT.md).
