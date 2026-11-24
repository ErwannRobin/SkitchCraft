# SkitchCraft landing page

A static page (HTML, CSS and plain JavaScript, no build step) that presents SkitchCraft and lets visitors try it:

- **Live editor** (`js/editor.js`): arrows, text with a halo, shapes, pen and highlighter, pixelate, step numbers,
  stamps and stickers on a sample picture, with move, bend, undo, copy, export and drag-out. The arrow is a port of
  `arrowOutline` in `app/src/annotate/geometry.ts` (`js/geometry.js`) and pixelate uses the app's block rule, so both
  look like the app's.
- **Redaction demo**: a blur on a layer next to pixels burned in, with one slider for both.
- **PDF demo**: a find bar and in-place line editing on a sample page.
- **Interface tour** with numbered hotspots on the README screenshots, the **comparison table** with filters, and a
  **command palette** (⌘K / Ctrl+K) for the page itself.

## Preview

```sh
python3 -m http.server -d site 8000   # then open http://localhost:8000
```

Opening `site/index.html` straight from disk also works.

## Assets

- `assets/*.webp`: the screenshots of `docs/screenshots/` at 1600 × 1000. Regenerate them after new screenshots:

  ```sh
  python3 -c "
  from PIL import Image
  for n in ['hero', 'annotate-dark', 'pdf', 'folder-grid', 'command-palette', 'start']:
      Image.open(f'docs/screenshots/{n}.png').convert('RGB').resize((1600, 1000), Image.LANCZOS).save(f'site/assets/{n}.webp', 'WEBP', quality=84, method=6)
  "
  ```
- `assets/icon.png`, `assets/favicon.png`: the app icon (`app/src/assets/app-icon.png`) at 128 and 32 px.
- `assets/fonts/`: Nunito 800 and 900 (latin), SIL Open Font License (`OFL-Nunito.txt`). Served from the site itself,
  so the page loads nothing from other hosts.

## Keep it true

The comparison table and the feature lists repeat facts from the main README. When a feature ships or the README table
changes, update `index.html` too. The page is English only for now.
