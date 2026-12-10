# Image layers, pixel selection, growing canvas, export sheet (contract)

Shared contract for the work on branch `feature/export-sheet-paste-layers-selection`.
TypeScript side already in place: `app/src/lib/types.ts`, `app/src/lib/backend.ts` (interface, Tauri wrappers, mock),
`useAnnotator().insertAnnotations`. Rust implements the commands named below.

## 1. Image annotation (`kind: 'image'`)

```ts
{ kind: 'image'; id: string; bounds: Rect; src: string; rotation?: number; opacity?: number; outline?: Color }
```

- `src`: `data:image/png;base64,…` (PNG only). The picture is stretched to `bounds` (document px).
- `rotation`: degrees clockwise around the centre of `bounds` (same convention as `rect`).
- `opacity`: 0..1, absent = 1. `outline`: optional halo like other kinds (may be ignored by Rust for images).
- Behaves like a `rect` for hit testing (inside the box = hit), moving, rotating; corner handles scale keeping the
  aspect ratio (Shift = free), edge handles stretch.
- Part of the picture: painted first (array order among image layers), then the redactions, then every other annotation. A redaction therefore hides what an image layer shows under it, and hit testing mirrors it (image layers are tested last).
- Image commands on selected image layers: with image layers selected, Adjust colours, Rotate left / right, Rotate by
  angle, Flip, Make an area / a colour transparent, Remove background and Upscale edit those layers instead of the
  picture (each layer turns about its own centre; pixel edits go through `editLayer`, one undo step; Adjust colours and
  Rotate by angle preview on the layers). The other image commands (crop, extend, straighten, red eyes, resize,
  replace) wait until nothing is selected. With nothing selected, every command edits the whole picture as before.
- Rust (`sc-annotate`, `Annotation::Image { id, bounds, src, rotation, opacity }`, serde tag `kind` = `"image"`):
  decode the data URL (base64 → PNG via tiny-skia `Pixmap::decode_png`), draw it into `bounds` with bilinear/bicubic
  filtering, rotated, with opacity. Bad data → warning, skipped, never a panic.

## 2. Backend commands (Tauri names in parentheses)

| TS (`Backend`) | Rust command | Notes |
|---|---|---|
| `clipboardImageLayer()` | `clipboard_image_layer` | `Option<ImageLayerData>`; reuses `sc_capture::clipboard_image()` |
| `clipboardFiles()` | `clipboard_files` | paths of files copied in the Finder / Explorer (`arboard` file list); empty when none |
| `imageFileLayer(path)` | `image_file_layer` | `Option<ImageLayerData>` of a picture file; `None` for a PDF, a video, a folder or another kind of file |
| `regionImage(docId, rect)` | `region_image` | base pixels only, rect snapped outward + clipped; error `invalid` if empty |
| `copyRegion(docId, rect)` | `copy_region` | arboard, like `copy_flattened` |
| `newBlankDocument(w, h, bg)` | `new_blank_document` | `bg`: `"white"` \| `"transparent"`; derived doc like `paste_image`, name `SkitchCraft-<date> at <time>` |
| `estimateExport(docId, ann, crop, options, pad)` | `estimate_export` | `u64` bytes. BMP exact. Others: render flattened, downscale to ≤ 1 MP, encode with the same options, scale bytes by pixel ratio (PNG/WebP-lossless/ORA: multiply by ratio^0.9 — compressors gain on large images). |
| `editImage(docId, op, region?)` | `edit_image` (+ `region: Option<Rect>`) | region: crop sub-image, run op, composite back at the same place (result must keep the sub-image size, else `invalid`). |
| `exportFlattened/copyFlattened/prepareDrag(…, pad?)` | existing + `pad: Option<Padding>` | see §4 |
| `editLayer(src, op)` | `edit_layer` | `LayerEditResult { layer: ImageLayerData, notes }`: runs `op` on the pixels of an image annotation's data URL (same gate, progress and cancel as `edit_image`) |

`ImageLayerData { dataUrl, width, height }` (camelCase JSON). `Padding { left, top, right, bottom }` (u32 px).

New `EditOp` variant: `{ op: 'clear' }` → `EditOp::Clear`: every pixel becomes transparent (with `region`: only those).

## 3. Pasting

- ⌘V (or the `paste` event / menu Paste) **while a picture is open** (not a PDF page, not an animation):
  `clipboardImageLayer()` → an `image` annotation, centred in the visible part of the picture, scaled down so it fits
  within 80 % of the picture (never scaled up), inserted with `insertAnnotations([a])` (selected, pointer tool).
  No picture open → unchanged (`pasteImage()` opens it as a new document).
- ⌘⇧V **replaces** the picture (today's paste behaviour) and shows a toast "Image replaced" with an **Undo** action
  (same undo as today's replaced-image restore) and the hint "⌘Z to undo".
- Text-field focus: native paste stays untouched.
- **Copied files** are read before the clipboard image (a file copied in the Finder also puts its icon there as a
  picture). ⌘V with a picture open: each file that is a picture becomes an `image` annotation (placed like a pasted
  image, each one a step lower than the previous). No picture open, a PDF page, an animation, or any file that is not a
  picture → the files are **opened** (`openPaths`). ⌘⇧V always opens them.
- **Drag and drop**: files dropped **on the picture** become `image` annotations centred where they were dropped (same
  rules as above); dropped anywhere else, or when they cannot be layers, they are opened as before.

## 4. Growing canvas (non-destructive)

- `canvasExtent(docW, docH, annotations, crop, measure)` (pure, `app/src/annotate/extent.ts`): `crop` when set; else
  the union of `{0,0,docW,docH}` and every annotation's `annotationBounds`, snapped outward to whole px.
- The view shows the extent: the picture at its place, the grown area as a transparent checkerboard "paper" with the
  same drop shadow as the picture; zoom-to-fit and scroll limits use the extent.
- Export / copy / drag: when the extent exceeds the picture, the UI translates annotations (and crop) by
  `(+left, +top)` and passes `pad` = how far the extent goes past each edge. Rust pads the base raster with
  transparent pixels **before** rendering annotations. Formats without alpha keep today's behaviour (white).
- `.skitchcraft` save keeps annotations in picture coordinates (no pad).
- Drawing / moving annotations must not be clamped to the picture, except the masking tools: redactions (pixelate,
  erase, block) are cut to the picture when drawn or resized, slid back inside when moved, and never grow the canvas.
  ⇧ while drawing one snaps it to 1:1, 4:3, 3:2, 16:9, 2:1 like the shapes; the snapped box shrinks evenly to stay on
  the picture.

## 5. Pixel selection (pointer tool)

- With the pointer tool, a drag that starts on the picture background (no annotation under the pointer):
  - ends with annotations intersecting the marquee → selects them (today's behaviour);
  - ends with none → a **pixel selection** (`Rect`, document px, clipped to the picture). ⌥-drag always makes a
    pixel selection.
  - ⇧ during the drag snaps the selection to 1:1, 4:3, 3:2, 16:9, 2:1 (either way), kept inside the picture.
  - ⌘ (Ctrl off macOS) at the press or during the drag makes an **elliptical** pixel selection (the ellipse inscribed in
    the rect; ⇧⌘ snaps it to a circle or one of the ratios). Every pixel operation takes the shape: `copyRegion`,
    `regionImage` (corners transparent), `editImage(…, region, regionShape)` (only pixels whose centre is inside
    change), and Pixelate makes an elliptical redaction.
- Advanced mode, pointer tool, nothing selected: the options bar offers **Hide annotations** (a view setting: export,
  copy and save keep them; presses cannot hit them). A drawing tool or a new annotation shows them again.
- ⌘C / ⌘X with annotations selected copy them **as objects** (marked JSON text on the system clipboard, never the
  picture under them); ⌘V pastes them as new annotations (slightly offset, or centred in view when they would land
  off the picture), into any picture of any window.
- Shown as marching ants + a small floating bar (same look as the context bar): **Copy** (⌘C, `copyRegion`),
  **Cut** (⌘X: `copyRegion` then `editImage(clear, region)`), **Delete** (⌫: clear), **Filters ▾** (the colour
  adjustments + remove background + red eye, applied with `region`), **Lift** (also by dragging inside the
  selection: `regionImage` → `editImage(clear, region)` → `insertAnnotations([image at the same bounds])`, then the
  drag moves it). Esc or a click outside drops the selection.
- Pasting after Copy/Cut gives an image annotation (§3).

## 6. Small items

- Advanced mode: the tool options are always pinned in the band above the image (no pin button). Simple mode keeps the
  floating bar and its pin. With the pointer tool and nothing selected, the band shows **Hide annotations** (greyed out
  when there is nothing to hide).
- The background around the image, behind the picture, carries the **Advanced** switch (top right, simple mode) and
  **Show shortcuts** (bottom right, advanced mode) (`ui/StageCorners.tsx`). The WebGL canvas is transparent outside the
  picture so the background shows through; a press on the bare background over a switch reaches it through the canvas
  (`useBackgroundControls`), a press on the picture stays with the canvas. Switched on, Advanced moves to the right end
  of the top bar's second line, at the same place (it slides right only when the commands need the room).
- Shortcut hints (key badges, keys in tooltips, the current tool's keys as faint text at the top left, behind the image)
  show only in advanced mode, while **Show shortcuts** is on. Simple mode never shows them; the Keyboard shortcuts sheet
  (⌘/) always does. Code: `ui/shortcutHints.ts`, `ui/ToolKeys.tsx`.

- Welcome screen: a **New** tile/button → `newBlankDocument(1600, 1000, 'white')` shown like a pasted image.
- ⌘W on the welcome screen (no picture open) closes the window (same path as the red close button).
- Size well (left palette): contextual — hidden for tools without a size (select with no selection, crop, redact),
  icon drawn for the active tool (arrow thickness for arrow/line, stroke for pen, outline thickness for shapes,
  letter size "A" for text, disc size for marker/stamps). Tooltip names what it changes ("Line width", "Text size"…).
- Export sheet: format cards without wrapped labels, neutral notes, estimated file size (§2 `estimateExport`).

## Rules for agents

- Follow the commit and translation rules in [CLAUDE.md](../CLAUDE.md): commit work in progress, rebase into a clean
  history at the end, and translate every new string in a separate commit.
- Keep `CARGO_TARGET_DIR` outside the repo.
- `app/src/App.tsx` is shared: make small, local edits; if an edit fails because the file changed, re-read that part.
