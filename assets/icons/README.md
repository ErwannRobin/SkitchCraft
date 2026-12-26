# Stamp icons

`fluent-filled-24.json` holds every icon of Microsoft's Fluent UI System Icons in the **Filled** style at **24 px**: the
icons a stamp can show instead of one of its built-in symbols (advanced mode, "More icons…"). One file instead of
thousands of SVGs: the interface loads it on demand, the Rust renderer embeds its path data (compressed, see
`crates/sc-annotate/build.rs`).

- Source: https://github.com/microsoft/fluentui-system-icons
- Upstream commit: acc9fdaa5aa29883ff9acf9b5c944c18d2eb7331 (also in the file, `commit`)
- Licence: MIT, Copyright (c) 2020 Microsoft Corporation, see `LICENSE`
- 2529 icons. Regenerate with `python3 -I scripts/icons/build.py <fluentui-system-icons checkout>` (the script's
  header gives the sparse checkout to make); it prints what it bundled and what it left out.

## Format

```json
{"source": "…", "commit": "…", "style": "filled", "size": 24, "icons": [[id, name, keywords, path], …]}
```

- `id`: the upstream file name without `ic_fluent_` and `_24_filled.svg` (`rocket`, `arrow_circle_down`). A stamp
  stores it in its `icon` field. Rows are sorted by id.
- `name`: the upstream readable name (`Arrow Circle Down`), in English.
- `keywords`: the upstream `metaphor` words (from the icon's `metadata.json`), space separated, without the words of
  the name. Empty for the icons upstream gives no metadata for.
- `path`: SVG path data on the 24 × 24 grid, filled with the **non-zero** rule in one colour. Only absolute `M`, `L`,
  `H`, `V`, `C` and `Z`, plain decimals rounded to 3 digits (0.001 px of the grid). An icon upstream draws with several
  `<path>` elements keeps them as parts separated by `|`; each part is filled on its own, as upstream does.

Both renderers map the grid to a square of 1.2 × the stamp's radius, centred on the disc (`STAMP_ICON_BOX` in
`app/src/annotate/geometry.ts`, `BOX` in `crates/sc-annotate/src/icons.rs`).

## What is left out

Counted by the build script at the commit above (173 files):

- 146 localised drawings (sub-folders such as `Text Bold/de/`): each of these icons has a default drawing, which is
  bundled;
- 23 right-to-left variants (`…_rtl`): the left-to-right drawing is bundled;
- 4 multi-colour icons (the pride flags): a stamp's icon has one colour.

Icons with no 24 px Filled drawing upstream are not part of this set: 485 of upstream's 3041 icon folders at that
commit (other sizes or styles only), counted on upstream's file list. The sparse checkout of the build script shows
only 386 of them, because the other 99 have no `metadata.json` either and are then not fetched at all. Two icons whose
view box is not 24 × 24 upstream (`document_table_search`, `mail_rewind`) are fitted into the grid as an SVG viewer
would. The script refuses, and counts, anything else the format cannot hold exactly (even-odd fills, opacity,
transforms, other elements or path commands): none at this commit.
