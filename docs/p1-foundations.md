# PRD P1 foundations — contracts (wave 2a)

These building blocks start the PRD P1 work. They have no dependencies on the P0 work running in parallel ([p0-completion.md](p0-completion.md)): two new crates and one standalone UI component. Wiring them into the app (commands, panels, menus) is wave 2b. The working rules of p0-completion.md apply (commits as in [CLAUDE.md](../CLAUDE.md)): edit only your files, `CARGO_TARGET_DIR=target/agent-<name>`, and done means fmt, clippy `-D warnings` and tests all clean.

| Owner | Files |
|---|---|
| **ora** | `crates/sc-ora/**` (new) |
| **meta** | `crates/sc-meta/**` (new) |
| **grid** | `app/src/folder/**` |

## sc-ora — OpenRaster read, write and compositing

Follow [openraster-compatibility.md](openraster-compatibility.md) exactly. It is the product boundary. The crate is independent of Tauri and of `sc-engine`, and uses straight-alpha 8-bit sRGB `image::RgbaImage`.

```rust
pub enum Blend { Normal, Multiply, Screen }            // svg:src-over, svg:multiply, svg:screen
pub struct Layer {
    pub name: String, pub x: i32, pub y: i32,
    pub opacity: f32,                                   // 0..=1
    pub visible: bool,
    pub blend: Blend,
    /// The original `composite-op` when it was not one of ours (displayed as Normal, written back unchanged if `image` was not modified).
    pub foreign_op: Option<String>,
    pub image: RgbaImage,
}
pub struct Document { pub width: u32, pub height: u32, pub layers: Vec<Layer> /* bottom first */ }
pub struct ReadResult { pub document: Document, pub warnings: Vec<String> }

pub fn read(path: &Path, limits: &Limits) -> Result<ReadResult, OraError>;
pub fn read_merged(path: &Path, limits: &Limits) -> Result<RgbaImage, OraError>; // mergedimage.png, else composite
pub fn write(doc: &Document, path: &Path) -> Result<(), OraError>;               // atomic: temp file + rename
pub fn composite(doc: &Document) -> RgbaImage;                                   // canvas-sized, straight alpha
pub fn thumbnail(img: &RgbaImage) -> RgbaImage;                                  // fits 256×256, never upscales
pub struct Limits { pub max_canvas_pixels: u64, pub max_layers: usize, pub max_uncompressed_bytes: u64 }
```

**Reading**
- `mimetype` is checked (a missing or wrong one is a warning, not an error).
- `stack.xml` is parsed with `quick-xml`; layers are listed top-most first in the file.
- Nested `<stack>` groups are flattened as the compatibility doc says: fold opacity and visibility into the children when that is equivalent, otherwise rasterize the group, with a warning.
- Non-PNG sources and unknown elements are ignored with a warning.
- Defences:
  - Zip-slip safe: only entries named by `stack.xml` are read, and absolute paths or `..` are rejected.
  - Decompressed sizes and layer counts are bounded by `Limits`.
  - PNG dimensions are checked before decoding.

**Writing**
- `mimetype` is the first entry, stored uncompressed, containing `image/openraster` with no newline.
- `stack.xml`: `<image w h version="0.0.5">` holding one `<stack>`. Each layer carries `src`, `name`, `x`, `y`, `opacity`, `visibility` and `composite-op`, top-most first.
- Then `data/layer<N>.png`, `mergedimage.png` (the full composite) and `Thumbnails/thumbnail.png`.

**Compositing:** Porter-Duff source-over with a separable multiply or screen blend (W3C compositing spec). Layer opacity multiplies the source alpha. Layers are placed at their offsets and clipped to the canvas. Do the math in f32 on premultiplied values.

**Tests**
- Write then read: properties are identical, pixels bit-identical.
- `mimetype` is the first stored entry.
- `stack.xml` is well-formed, with a golden structure check.
- The thumbnail is at most 256 px.
- `mergedimage` equals `composite` within ±1.
- Blend modes against hand-computed pixels.
- Nested-stack folding, unknown composite-op round-trip, zip-slip and oversized-layer rejection, and a missing mergedimage.

## sc-meta — image metadata for the inspector

```rust
pub struct Metadata {
    pub camera_make: Option<String>, pub camera_model: Option<String>, pub lens: Option<String>,
    pub exposure_time: Option<String>,   // "1/125 s"
    pub f_number: Option<f32>, pub iso: Option<u32>,
    pub focal_length_mm: Option<f32>, pub focal_length_35mm: Option<u32>,
    pub exposure_bias_ev: Option<f32>, pub flash: Option<String>, pub white_balance: Option<String>,
    pub date_taken: Option<String>,      // ISO 8601 local, with the offset when OffsetTimeOriginal exists
    pub orientation: Option<u16>,
    pub gps: Option<Gps>,                // { latitude, longitude, altitude_m: Option<f64> } in decimal degrees
    pub software: Option<String>, pub artist: Option<String>, pub copyright: Option<String>, pub description: Option<String>,
    pub dpi: Option<(f32, f32)>,
    /// Every readable tag, for the "All metadata" disclosure: group ("Image", "Photo", "GPS", "Interop", …), tag name, display value.
    pub entries: Vec<Entry>,
}
pub fn read_file(path: &Path) -> Result<Metadata, MetaError>;  // Ok(default) when the file has no metadata
pub fn read_bytes(bytes: &[u8]) -> Result<Metadata, MetaError>;
```

- EXIF comes through `kamadak-exif` (JPEG APP1, TIFF, PNG `eXIf`, WebP `EXIF`, HEIF), with serde `Serialize` (camelCase).
- Values are trimmed. Binary or very long values (over 256 chars) are summarized as "(n bytes)".
- Never panic on malformed data: return what could be read plus `MetaError` only for I/O.
- Tests build minimal JPEG and PNG files with EXIF segments by hand (no binary fixtures over 20 KB in the repo). They cover the GPS conversion (degrees, minutes and seconds with a hemisphere ref), the exposure-time formatting, and malformed input.

## GridView — folder as a thumbnail grid (UI)

`app/src/folder/GridView.tsx`: a standalone component, integrated by wave 2b.

```ts
export type SortKey = 'name' | 'modified' | 'size' | 'dimensions';
export interface SortChoice { key: SortKey; descending: boolean }
interface Props {
  listing: FolderListing; backend: Backend;
  /** Index shown in the viewer (highlighted, scrolled into view on mount). */
  current: number | null;
  annotated?: ReadonlySet<string>;          // paths with annotations (badge)
  sort: SortChoice; onSort(s: SortChoice): void;
  thumbSize: number; onThumbSize(px: number): void;   // 96..256
  onOpen(index: number): void;              // Enter, double-click
  onClose(): void;                          // Esc, back button
  /** Two picked items for side-by-side comparison (⌘-click the second); optional. */
  onCompare?(a: number, b: number): void;
}
```

- **Virtualized:** render only the visible rows plus one row of overscan. It must stay smooth with 10 000 entries, using `backend.thumbUrl(listing.listingId, i)` with `loading="lazy"`.
- **Keyboard:** arrows, Home/End, PageUp/PageDown, Enter, Esc, Space for a quick look (`onOpen`). Visible focus ring. ARIA `grid`, `row` and `gridcell` roles with `aria-selected`.
- **Toolbar:** sort menu (key + direction), size slider, item count, Back. Captions show the name and, on hover, the size and date. A badge marks annotated items.
- **Styles** in `app/src/folder/folder.css` with the tokens of `styles.css`.
- **Tests:** layout math (columns, visible range) and keyboard navigation reducers as pure functions.

---

# Wave 2b — wiring the P1 foundations into the app

Starts after wave 1 (P0) is integrated. Same working rules.

| Owner | Files |
|---|---|
| **library (Rust)** | `crates/sc-engine/**`, `crates/sc-folder/**`, `app/src-tauri/src/{commands,lib,menu}.rs`, new `app/src-tauri/src/library.rs`, `app/src-tauri/tauri.conf.json` |
| **viewer (UI)** | `app/src/viewer/**`, new `app/src/compare/**` |
| **workspace (UI)** | `app/src/App.tsx`, new `app/src/inspector/**`, `app/src/session/ExportSheet.tsx`, `app/src/ui/{commands,ShortcutsSheet}.ts(x)`, `app/src/folder/**` |

Types and Backend methods are added by the integrator in `lib/types.ts` and `lib/backend.ts` (Tauri bindings and mock) before the agents start.

## Rust (library)

- **ORA as an image:** `sc-engine` decodes `.ora` through `sc_ora::read_merged` (format `"ora"`, `has_alpha = true`). `open_image`, preload and thumbnails then work unchanged. `sc-folder` lists `.ora`.
- **Sort by dimensions:**
  - `SortKey::Dimensions`, JSON `"dimensions"`: pixel count ascending, ties by name, unknown last.
  - Header-only reads (`image::image_dimensions`; ORA via the `<image w h>` of `stack.xml`; SVG via `usvg` size), in parallel with rayon.
  - `FolderEntry` gains `width` / `height` (`null` when not read). They are filled only for this sort.
- **`image_metadata(path)` → `ImageMetadata`:** `sc_meta::read_file`, run on a blocking thread. An unreadable or unsupported file returns the default (all null, empty `entries`); only a missing file is an error.
- **ORA export:** `export_flattened` with `options.format = "ora"` writes an OpenRaster file per [openraster-compatibility.md](openraster-compatibility.md):
  - Layer `Background`: the current image with every redaction burned in (solid and pixelate, verified like a flat export).
  - Layer `Annotations`: every other annotation rendered on a transparent canvas. Halos and blends must match the flat export. Add a test comparing `composite(ora)` with the flat render, within ±2.
  - The crop applies to both layers. `mergedimage.png` and the thumbnail come from `sc-ora`. The extension must be `.ora`.
- **Menu (macOS):**
  - View ▸ Grid `view.grid` (⌘J), View ▸ Inspector `view.inspector` (⌘I).
  - File ▸ Compare With… `view.compare`.
  - Image items unchanged.
- **File association:** `ora` (role Editor, MIME `image/openraster`).

## UI (viewer)

- `CanvasHandle` gains:
  - `getView(): NormView | null` and `setView(v: NormView)`. `NormView = { zoom: number; fx: number; fy: number }`, where `zoom` = scale / fit scale, and `fx`, `fy` are the centre as fractions of the image size. Two images of different sizes then align proportionally.
  - `onViewChange?(v: NormView)`, a prop called on every user-driven view change. Programmatic `setView` calls do not echo.
- **`app/src/compare/CompareView.tsx`:**
  - Props: `{ backend, left: ImageSummary, right: ImageSummary, onClose(), onSwap() }`.
  - Two `ImageCanvas` side by side, each with a name label.
  - "Sync zoom and position" toggle (default on). Fit both, 100 % both, a swap button, Esc to close.
  - No annotation tools. Tiles load independently.
  - Tests for the NormView conversions.

## UI (workspace)

- **Inspector panel** (`app/src/inspector/InspectorPanel.tsx`), toggled by ⌘I / `view.inspector` / a top-bar button. It shares the right-panel slot with Stickers: tabs Stickers | Info.
  - File: name, format, pixel size, file size, modified date, colour profile, bit depth, alpha.
  - Camera summary: "1/125 s · f/2.8 · ISO 100 · 50 mm (75 mm eq.)", lens, date taken.
  - GPS with a "Contains location" badge, coordinates hidden until clicked.
  - An "All metadata" disclosure table.
  - Derived documents show "Edited image (not saved yet)" and the source's metadata. Loading and empty states are required.
- **Grid view:** `view.grid` / ⌘J / a filmstrip button switch the stage to `GridView` for the current listing.
  - Sort and thumb size are kept in `localStorage`.
  - Sorting re-fetches the listing with `listFolder(folder, key)`. Descending reverses the entries in one shared array, so the filmstrip, grid and ← → navigation agree.
  - `onOpen` opens the image and leaves the grid. ⌘-click pair → compare.
- **Compare:** `view.compare` (pick a file) or the grid pair opens `CompareView` in place of the stage. Exiting returns to the previous document unchanged.
- **Export sheet:** format "OpenRaster (.ora)" with the note "Keeps annotations on their own layer; they become pixels when reopened".
- **Open dialog:** filters include `ora`.
- **Registry ids:** `view.grid`, `view.inspector`, `view.compare`, plus ShortcutsSheet entries.
