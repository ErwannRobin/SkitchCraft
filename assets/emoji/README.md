# Emoji assets

## Emoji list

`unicode.json` lists every standard emoji (fully-qualified, without skin-tone variants), grouped as in Unicode's
`emoji-test.txt`. The pickers show the ones the system's emoji font draws, so emoji too new for the system stay hidden
until an OS update adds them. Regenerate it after a new Unicode emoji release with `python3 scripts/emoji/unicode.py`.
Source: https://unicode.org/Public/emoji/latest/emoji-test.txt (Unicode License v3).

## Bundled artwork

Curated subset of Microsoft Fluent Emoji, Flat style, as standalone SVGs named by Unicode code point (`<id>.svg`). Metadata is in `manifest.json`. This artwork is used where the platform has no colour emoji font, and by the Rust
renderer when the UI has not supplied the platform's rendering.

- Source: https://github.com/microsoft/fluentui-emoji
- Upstream commit: 1ffb34c752ecf5d402f04cfb4b392c77f57c54bc
- Style: Flat (default skin tone where applicable)
- Licence: MIT, see `LICENSE`
- Curated subset of 162 emoji; regenerate with `python3 scripts/emoji/build.py <fluentui-emoji checkout>` (the id list lives in that script).
