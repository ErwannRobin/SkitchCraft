# Emoji assets

## Emoji list

`unicode.json` lists every standard emoji (fully-qualified, without skin-tone variants), grouped as in Unicode's
`emoji-test.txt`. The pickers show the ones the system's emoji font draws, so emoji too new for the system stay hidden
until an OS update adds them. Regenerate it after a new Unicode emoji release with `python3 scripts/emoji/unicode.py`.
Source: https://unicode.org/Public/emoji/latest/emoji-test.txt (Unicode License v3).

## Search data

- `shortcodes.json`: Slack and GitHub shortcodes by emoji id (`{"1f44d": ["+1", "thumbsup"], …}`), GitHub's first.
  Source: [emojibase-data](https://github.com/milesj/emojibase) 18 (`en/shortcodes/github.json` from gemoji,
  `en/shortcodes/iamcal.json` from Slack's emoji-data), MIT.
- `i18n/<lang>.json`: emoji names and keywords for English and every interface language (`{"2764": [name, keyword, …]}`),
  the first entry is the CLDR short name. Loaded on demand by the emoji search. Source: Unicode CLDR 49 annotations and
  derived annotations (npm `cldr-annotations-full`, `cldr-annotations-derived-full`), Unicode License v3.

Regenerate (after `unicode.json` or a new interface language):

```sh
npm install --prefix /tmp/emoji-data cldr-annotations-full@49 cldr-annotations-derived-full@49 emojibase-data@18
python3 scripts/emoji/search.py /tmp/emoji-data
```

## Bundled artwork

Curated subset of Microsoft Fluent Emoji, Flat style, as standalone SVGs named by Unicode code point (`<id>.svg`). Metadata is in `manifest.json`. This artwork is used where the platform has no colour emoji font, and by the Rust
renderer when the UI has not supplied the platform's rendering.

- Source: https://github.com/microsoft/fluentui-emoji
- Upstream commit: 1ffb34c752ecf5d402f04cfb4b392c77f57c54bc
- Style: Flat (default skin tone where applicable)
- Licence: MIT, see `LICENSE`
- Curated subset of 162 emoji; regenerate with `python3 scripts/emoji/build.py <fluentui-emoji checkout>` (the id list lives in that script).
