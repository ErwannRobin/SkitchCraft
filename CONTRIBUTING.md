# Contributing to SkitchCraft

Thank you for helping! Bug reports, ideas, translations and code are all welcome.

Everyone who takes part must follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting a bug or asking for a feature

- In the app, use **Help → Send feedback…**: it can attach the diagnostics and a screenshot. Bug reports and ideas
  become public [GitHub issues](https://github.com/ErwannRobin/SkitchCraft/issues); your e-mail is never published.
- Or [open an issue](https://github.com/ErwannRobin/SkitchCraft/issues/new/choose) on GitHub directly and pick the bug
  report or feature request form.
- Security problems: please do not open a public issue, see [SECURITY.md](SECURITY.md).

## Working on the code

The [Development](README.md#development) section of the README lists the prerequisites and the `make` targets.
Before you open a pull request, run:

```bash
make check
```

The rules in [CLAUDE.md](CLAUDE.md) apply to everyone, humans and agents:

- Work on a branch and open a pull request against `main`. Use
  [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `i18n:`…).
- Every text the user sees goes through `t('English text')`, with a real translation in **every** file of
  `app/src/i18n/locales/`, in its own `i18n:` commit.
- When you change the interface: `make a11y` (see [ACCESSIBILITY.md](ACCESSIBILITY.md)).
- When you change Rust code: `cargo fmt`, `cargo clippy -- -D warnings` and `cargo test` for the crates you touched.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE) of the project.
