# Draft font

`CommunitySans.ttf` is the font of what is written in the Draft style: texts, step numbers and stamp labels.

- Source: https://communitysans.com, npm package `community-sans` 1.0.0
- License: SIL Open Font License 1.1, see `OFL.txt`
- This file is used by the Rust renderer (`crates/sc-annotate/src/text.rs`). The interface uses
  `app/src/CommunitySans.woff2`, the same font from the same package. Update both together: texts must have the same
  width on screen and in exports.
- It has the letters of most Latin languages, Polish included. Letters it lacks (some Turkish and Vietnamese ones, and
  every other script) are drawn in the usual font.
