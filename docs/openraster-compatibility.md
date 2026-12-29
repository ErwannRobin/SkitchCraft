# OpenRaster compatibility boundary

OpenRaster (`.ora`) is the only layered document format, a deliberate product boundary ([D7](decisions.md#d7--layered-documents-are-openraster-only)). It gives users editable layers without a proprietary file. The cost is that **anything ORA cannot express is converted or dropped on save**. This document states exactly what survives, so the UI, tests and support answers say the same thing.

ORA I/O ships in PRD Phase 4. This boundary is fixed now, so earlier phases do not build features that depend on round-tripping data ORA cannot hold.

## File structure we write

| Entry | Rule |
|---|---|
| `mimetype` | First ZIP entry, stored uncompressed, content `image/openraster` (no newline) |
| `stack.xml` | `<image w h>` with one root `<stack>`; layers listed top-most first |
| `data/*.png` | One PNG per raster layer: 8-bit RGBA, sRGB, straight alpha |
| `mergedimage.png` | Full-size flattened composite, written on every save |
| `Thumbnails/thumbnail.png` | Composite scaled to at most 256 × 256 |

> Correction to PRD §9.3: the thumbnail path is `Thumbnails/thumbnail.png`, not `thumbnail.png` at the archive root.

Layer attributes we write: `src`, `name`, `x`, `y`, `opacity` (0–1), `visibility` (`visible` or `hidden`), `composite-op`.

## Round-trip matrix

"Other apps" means ORA-capable editors such as Krita, MyPaint and GIMP. Phase 4 tests check this column against real files.

| Content in the session | Written to ORA as | Reopened in this app | Reopened in other apps |
|---|---|---|---|
| Base image | Raster layer | ✅ Raster layer | ✅ |
| Raster layers | One PNG layer each | ✅ | ✅ |
| Layer order, name, visibility, opacity, offset | `stack.xml` attributes | ✅ Preserved | ✅ |
| Backdrop (padding, color or gradient, shadow, rounded corners; D26) | **Rasterized**: one layer named `Backdrop` at the bottom, the canvas grown by the padding, the other layers moved by it and cut to the picture's rounded corners (what annotations draw outside the picture is left uncut). The layers flatten to the flat export, but for the arc of a rounded corner where the picture and an annotation are both opaque: each layer is cut on its own there, which gives an edge one pixel wide slightly harder than the flat export's | ⚠️ Pixels only: reopened as a layer, no longer a setting | ✅ As pixels |
| Blend: normal / multiply / screen | `svg:src-over` / `svg:multiply` / `svg:screen` | ✅ Preserved | ✅ where supported |
| Arrows, shapes, markers, highlights, pen | **Rasterized** into one transparent layer named `Annotations` | ⚠️ Pixels only, objects no longer editable | ✅ As pixels |
| Text annotations and text layers | **Rasterized** | ⚠️ Pixels only | ✅ As pixels |
| Languages (D28) | One language: the one shown when exporting | ⚠️ The other languages are not in the file (`.skitchcraft` keeps them) | ✅ As pixels |
| Spotlights | **Rasterized** into the `Annotations` layer: one black, partly transparent dim layer with a hole per spotlight (a rectangle or an ellipse with the Spotlight option) (over the annotations drawn before it) | ⚠️ Pixels only | ✅ As pixels |
| Magnifiers | **Rasterized** into the `Annotations` layer: a rectangle or an ellipse with the Magnifier option holds the enlarged pixels of the picture and of the annotations drawn before it (redactions applied) | ⚠️ Pixels only (it does not follow later edits of the picture layer) | ✅ As pixels |
| Solid redactions | **Burned into every layer beneath**, `mergedimage.png` and the thumbnail | ✅ Original pixels are gone | ✅ |
| Pixelate / blur ("obscure") | Rasterized into the layers beneath, like redactions | ⚠️ Not secure (D6) | ⚠️ |
| Undo history | Not saved | ❌ | ❌ |
| Selection, zoom, viewport, active tool | Not saved | ❌ | ❌ |
| EXIF / XMP metadata | Not saved: ORA has no standard slot | ❌ Orientation is already baked into pixels | ❌ |
| Embedded ICC profile | Layers are stored as sRGB | ⚠️ Wide-gamut sources stay gamut-mapped | ⚠️ |
| Bit depth above 8 bits per channel | Reduced to 8-bit | ⚠️ | ⚠️ |
| Resolution (DPI) | Omitted | ❌ | ❌ |

**Why redactions are burned in:** if a redaction were stored only in an `Annotations` layer above an untouched base layer, anyone could hide that layer and read the original. The PRD (§4.4, §6.3) forbids a removable overlay, and that rule applies to ORA as well as flat exports.

## Importing ORA files from other apps

| Input | Behavior |
|---|---|
| PNG raster layers | Loaded as raster layers |
| Other `composite-op` values (`svg:overlay`, `svg:darken`, …) | Displayed as Normal with a warning. The original value is kept and written back unchanged if the layer was not modified |
| Nested `<stack>` groups | Flattened into a linear layer list. Group opacity and visibility are folded into child layers when that is mathematically equivalent; otherwise the group is rasterized to one layer, with a warning |
| Non-PNG layer sources, unknown elements and attributes | Ignored with a warning; not written back |
| Missing `mergedimage.png` | Accepted; the composite is rebuilt from the layers |
| Layers larger than the canvas, or offset outside it | Preserved; clipped only for display |

## User-facing rules

- The first time a session with annotations or text is saved as ORA, show: *"Annotations and text will be converted to pixels in the saved file. They will not be editable as objects after reopening."*
- Saving to a flat format (PNG, JPEG, WebP) warns that layers and annotations will be flattened (PRD §9.4).
- Never write unknown or private data into the ORA file to keep vectors editable (see below).

## Considered and deferred: a private vector sidecar

Our own app could store annotation objects in a private ZIP entry (for example `x-sc/annotations.json`) to restore editability. This is **deferred**:

- Other editors may modify the raster `Annotations` layer and keep the sidecar. Reopening would then resurrect stale vectors that no longer match the pixels.
- It invites a de facto proprietary format inside a standard one.
- A safe version would need a content hash of the annotation layer: restore objects only when the hash matches, otherwise fall back to pixels. Revisit after Phase 4 if users ask for it.

## Phase 4 compatibility tests

- Save then load in this app: supported layer properties are bit-identical, and pixels are identical for 8-bit sRGB content.
- Files produced by Krita, MyPaint and GIMP open with the documented degradations, and no file opens silently wrong.
- Structure checks: `mimetype` is the first entry and stored; `stack.xml` is well-formed and valid; the thumbnail is at most 256 px; `mergedimage.png` matches our own composite within tolerance.
- Redaction: no layer, merged image or thumbnail contains the original pixels under a solid redaction.
