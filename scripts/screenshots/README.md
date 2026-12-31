# README screenshots

The pictures in `docs/screenshots/` are taken from the real UI running in headless Chrome on the browser mock backend,
fed with sample pictures through the mock's `?showcase=<manifest>` parameter (see `app/src/lib/backendMock.ts`).

```sh
(cd app && npx vite build)                # the UI, built into app/dist
node scripts/screenshots/render-samples.mjs   # sample pictures and PDF -> scripts/screenshots/out/samples
node scripts/screenshots/shoot.mjs            # every scene; or name some: hero dark start grid pdf palette languages
```

- `samples/`: the sources of the sample pictures (a made-up dashboard, generated landscapes, a short PDF).
- `manifest.mjs`: the sample folder and the annotations of the two `.skitchcraft` documents, with the dashboard's
  callout translated for each interface language.
- `shoot.mjs`: the scenes. English shots are 2× (2560 × 1600); `languages` writes one 1× hero per language to
  `docs/screenshots/<lang>/hero.png`, used by the translated READMEs in `docs/i18n/`.
- The `preview` scene writes `site/og/app.jpg` and `site/og/app-<lang>.jpg`, the app in the site's link previews, in
  every interface language (see `site/README.md`). Run `node scripts/screenshots/shoot.mjs preview` to update only
  those pictures, or `… preview fr ja` for some languages.

Needs Node.js 22+ and Google Chrome or Chromium (set `CHROME=/path/to/chrome` if it is elsewhere). No npm packages.
