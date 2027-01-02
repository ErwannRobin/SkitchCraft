# Phase 0 prototype — architecture and contracts

This is the contract between modules in the Phase 0 prototype ([D1](../decisions.md)). If code deviates from it, change this file in the same commit.

**Goal:** validate the riskiest foundations: open a large JPEG or PNG, display it smoothly, navigate a folder, render annotations on screen and in a flattened export, all measured on macOS and Windows.

**Out of scope:** final visual design, editing, layers, ORA I/O, capture, SQLite, installers, cloud.

## Layout

| Path | Package | Responsibility |
|---|---|---|
| `crates/sc-engine` | `sc-engine` (lib) | Decode, EXIF orientation, ICC→sRGB, tile pyramid, image store with memory budget, thumbnails, encode |
| `crates/sc-annotate` | `sc-annotate` (lib) | Annotation model (serde), CPU rasterizer (tiny-skia) for flatten/export, redaction verification |
| `crates/sc-edit` | `sc-edit` (lib) | Destructive image operations behind the advanced commands: rotate, flip, crop, extend, upscale, perspective, red-eye, background removal |
| `crates/sc-folder` | `sc-folder` (lib) | Folder scan, sort, sibling navigation, thumbnail disk cache |
| `crates/sc-bench` | `sc-bench` (bin) | Synthetic test images plus headless measurements, output as Markdown/JSON |
| `app/` | `sc-ui` (npm) | React + TS UI, WebGL2 tile renderer, annotation overlay, mock backend |
| `app/src-tauri` | `sc-app` | Tauri 2 shell: commands, `sc` URI protocol, wiring |

Dependency rules:

- `sc-engine`, `sc-annotate` and `sc-folder` do not depend on each other or on Tauri.
- `sc-bench` depends on `sc-engine` only.
- `sc-app` wires everything together.

## Conventions

- **Raster:** RGBA8, sRGB-encoded, straight (non-premultiplied) alpha, tightly packed rows (stride = width × 4), EXIF orientation already applied.
- **Document space:** pixel coordinates of the oriented full-resolution image. Origin top-left, +x right, +y down, floating point. All annotation geometry is stored in document space.
- **Pyramid:** level 0 is full resolution. Level n+1 is `ceil(w/2) × ceil(h/2)` of level n, built with an alpha-weighted 2×2 box filter (averaging premultiplied values, so no halos). The last level fits in one tile; there is always at least one level.
- **Tiles:** T = 512. Tile `(level, col, row)` covers x ∈ [col·T, min((col+1)·T, levelWidth)) and the same for y. Edge tiles are smaller.
- **Paths:** UTF-8 strings over IPC. Canonicalize with `dunce::canonicalize`, which avoids `\\?\` verbatim paths on Windows.

## sc-engine

```rust
pub const TILE_SIZE: u32 = 512;

pub enum EngineError { Io(std::io::Error), Unsupported(String), Decode(String),
                       TooLarge { width: u32, height: u32, max_pixels: u64 }, Encode(String) } // thiserror

pub struct DecodeOptions { pub max_pixels: u64, pub color_manage: bool }  // Default: 1 << 28, true
pub struct Raster { pub width: u32, pub height: u32, pub pixels: Vec<u8> }   // see Conventions
pub struct SourceInfo { pub format: String,            // "jpeg" | "png" | "webp" | "gif" | "bmp" | "tiff"
                        pub file_size: u64, pub exif_orientation: u8,      // 1..=8 (1 when absent)
                        pub icc_profile: Option<String>,                    // profile description, or "embedded"
                        pub color_converted: bool, pub source_bit_depth: u8, pub has_alpha: bool }
pub struct DecodeTimings { pub decode_ms: f64, pub orient_ms: f64, pub color_ms: f64 }

pub fn decode_file(path: &Path, opts: &DecodeOptions) -> Result<(Raster, SourceInfo, DecodeTimings), EngineError>;
pub fn decode_bytes(bytes: &[u8], opts: &DecodeOptions) -> Result<(Raster, SourceInfo, DecodeTimings), EngineError>;

pub struct LevelInfo { pub width: u32, pub height: u32, pub cols: u32, pub rows: u32 } // Serialize, camelCase
pub struct TileRect { pub x: u32, pub y: u32, pub width: u32, pub height: u32 }
pub struct Pyramid { /* private */ }
impl Pyramid {
    pub fn build(base: Raster) -> Pyramid;                    // rayon-parallel
    pub fn levels(&self) -> &[LevelInfo];
    pub fn level(&self, level: usize) -> Option<&Raster>;
    pub fn tile_rect(&self, level: usize, col: u32, row: u32) -> Option<TileRect>;
    pub fn tile_rgba(&self, level: usize, col: u32, row: u32) -> Option<Vec<u8>>; // tightly packed w*h*4
    pub fn memory_bytes(&self) -> u64;
}

pub type DocId = u64;                                          // starts at 1, never reused
pub struct OpenTimings { pub decode_ms: f64, pub orient_ms: f64, pub color_ms: f64,
                         pub pyramid_ms: f64, pub total_ms: f64 }
pub struct OpenImage { pub id: DocId, pub path: PathBuf, pub info: SourceInfo,
                       pub pyramid: Pyramid, pub timings: OpenTimings }
impl OpenImage { pub fn summary(&self, from_cache: bool) -> ImageSummary; }  // JSON shape below

pub struct ImageStore { /* Send + Sync */ }
impl ImageStore {
    pub fn new(budget_bytes: u64, opts: DecodeOptions) -> Self;
    /// Open and mark as *active* (never evicted). Keyed by (canonical path, size, mtime).
    /// Resident → returned (from_cache = true). Being loaded by another thread → waits for it.
    /// Otherwise decodes + builds the pyramid, then evicts least-recently-used non-active images
    /// until resident bytes <= budget. Errors are not cached.
    pub fn open(&self, path: &Path) -> Result<(Arc<OpenImage>, bool /* from_cache */), EngineError>;
    /// Like open but does not change the active image; skips (Ok(None)) if it could only fit by evicting the active image.
    pub fn preload(&self, path: &Path) -> Result<Option<Arc<OpenImage>>, EngineError>;
    pub fn get(&self, id: DocId) -> Option<Arc<OpenImage>>;   // touches LRU; never holds the lock while copying pixels
    pub fn close(&self, id: DocId);
    pub fn stats(&self) -> StoreStats;                         // { openImages, residentBytes, budgetBytes } camelCase
}

pub struct EncodedImage { pub bytes: Vec<u8>, pub mime: &'static str, pub width: u32, pub height: u32 }
/// Decode (orientation + color) → fit inside max_side (never upscale) → JPEG q80, or PNG if it has alpha.
pub fn thumbnail(path: &Path, max_side: u32) -> Result<EncodedImage, EngineError>;
pub enum ExportFormat { Png, Jpeg { quality: u8 } }
pub fn export_format_for_path(path: &Path) -> Option<ExportFormat>;   // .png → Png, .jpg/.jpeg → Jpeg{90}
pub fn encode(raster: &Raster, format: ExportFormat) -> Result<Vec<u8>, EngineError>;
```

**v3 addition (image edits).** `ImageStore::insert_derived(&self, image: RgbaImage, display_name: &str) -> Result<ImageSummary, EngineError>` registers an edited image as a new document: lossless temp file in the session temp dir (the LRU's reload source; deleted on `close` and at exit), pyramid built from memory, `derived: true`. `ImageStore::full_image(id)` returns the full-resolution pixels (re-opening an evicted document).

## sc-annotate

The JSON shape is shared by Rust (`#[serde(tag = "kind", rename_all = "camelCase")]`) and TypeScript (`app/src/lib/types.ts`). The visual style is the Skitch-style finish described in [docs/ui/skitch-style.md](../ui/skitch-style.md). **Model v3** adds rotation, a border (halo) color, bent arrows and emoji stickers; v2 JSON still parses.

```ts
type Point = { x: number; y: number };                                // document px
type Rect  = { x: number; y: number; width: number; height: number }; // width, height >= 0
type Color = { r: number; g: number; b: number; a: number };          // 0..255
type Stroke = { color: Color; width: number };                        // width in document px
type StampSymbol = 'check' | 'cross' | 'heart' | 'star' | 'question' | 'exclamation';
type Annotation =
  | { kind: 'arrow';     id; start: Point; end: Point; stroke: Stroke; via?: Point | null; via2?: Point | null; head?: boolean; outline?: Color; draft?: number }
  | { kind: 'rect';      id; bounds: Rect; stroke: Stroke | null; fill: Color | null; cornerRadius: number; rotation?: number; outline?: Color; highlight?: boolean; spotlight?: number; magnify?: number; glass?: boolean; castShadow?: boolean; draft?: number }
  | { kind: 'ellipse';   id; bounds: Rect; stroke: Stroke | null; fill: Color | null; rotation?: number; outline?: Color; highlight?: boolean; spotlight?: number; magnify?: number; glass?: boolean; castShadow?: boolean; draft?: number }
  | { kind: 'triangle';  id; bounds: Rect; stroke: Stroke | null; fill: Color | null; apex?: number; rotation?: number; outline?: Color; highlight?: boolean; spotlight?: number; draft?: number }
  | { kind: 'text';      id; position: Point; content: string; color: Color; size: number; background: Color | null; rotation?: number; outline?: Color }
  | { kind: 'marker';    id; position: Point; number: number; color: Color; radius: number; rotation?: number; outline?: Color; draft?: number }
  | { kind: 'stamp';     id; position: Point; symbol: StampSymbol; icon?: string; color: Color; radius: number; label: string | null; rotation?: number; outline?: Color; draft?: number }
  | { kind: 'emoji';     id; center: Point; size: number; glyph: string; rotation?: number; outline?: Color }
  | { kind: 'highlight'; id; bounds: Rect; color: Color; rotation?: number }       // color.a = opacity
  | { kind: 'redaction'; id; bounds: Rect; method: 'solid' | 'pixelate' }
  | { kind: 'pen';       id; points: Point[]; stroke: Stroke; highlighter: boolean; outline?: Color; draft?: number };
```

Rust defaults (`#[serde(default)]`): `cornerRadius` 0, `highlighter` false, `rotation` 0, `apex` 0.5, `via` and `via2` none, `outline` opaque white. Serialization may omit defaults.

### Geometry rules (v3)

Both renderers follow these rules, so the screen matches the export. All lengths are document px.

**Render order.** First the redactions, applied to the base image only: every `pixelate` (array order), then every `solid` (array order), then the solids are verified. Then every other annotation, in array order. Solid always wins over pixelate. A redaction therefore never alters an annotation, whatever its position in the array; on screen, redaction previews are drawn below all other annotations.

**Spotlight** (rect, ellipse, triangle; `spotlight` = strength 0..1, absent = off). All the spotlights of a picture share **one** dim layer: black at that opacity, over the whole canvas, with one hole per spotlight (its shape with its corner radius, rotated around its center). The holes are cut from a single mask, so two spotlights never darken the picture twice. The layer is drawn just under the first spotlight of the list and takes its strength (clamped; the app keeps every spotlight at the same value): the picture and the annotations before it are darkened, that shape and those after it stay bright. Edited lines of a PDF page's own text are page content: always under the layer. Non-finite bounds, rotation or strength, or a negative size: that shape is no hole and is neither the place nor the strength of the layer (`dimLayer` in `spotlight.ts`, `dim_layer_at` in `raster.rs`). An older app ignores the field and draws the plain shape, so the `.skitchcraft` version stays 1.

**Magnifier** (rect, ellipse; `magnify` = zoom, absent = off). The shape shows what is behind it enlarged about its own center `c`: its point `p` shows the point `c + (p − c) / magnify` of the picture. The zoom is drawn clamped to 1..16; the interface offers 1.5–6 (default 2). When the shape is turned, only its outline turns: what it shows stays upright. **What it shows**: the canvas as it is when the shape is drawn in list order, so the picture, **every redaction** (they are all burned in before any other annotation, wherever they are in the list) and the annotations before it, with the spotlights' dim layer when that is drawn before it; never the annotations after it, never itself. A magnifier behind another is shown enlarged too. Pixels are interpolated (bilinear) and laid over what is there (source-over), so outside the picture nothing is shown. Order: the dim layer when it is drawn at this shape, the enlarged pixels cut to the shape, then the shape itself (fill, stroke, halo, shadow) as any other. The interface gives a magnifier no fill and makes outline, filled, spotlight and magnifier one choice. Its inside can be clicked, like a filled shape. Non-finite bounds, rotation or zoom, or an empty size: nothing is enlarged. A backdrop is put around the result last, so a magnifier never shows it. An older app ignores the field and draws the plain shape, so it does not raise the `.skitchcraft` version. The live drawing overlay has no pixels to enlarge: shapes drawn there are plain.

**Look of a magnifier** (only with `magnify`; absent = off; the interface turns both on for a new one). `castShadow`: a soft shadow that falls to the bottom right on screen, however the shape is turned: black at 0.4, moved by 0.13 × the shorter side, sigma 0.03 × the shorter side. It is drawn under the enlarged pixels, which are copied before it, so a magnifier never shows its own shadow. `glass`: light on the enlarged pixels, under the outline: a darker edge, a lit rim, a bright crescent on the side of the light (top left on screen), and a reflection (a small window on an ellipse, two bands on a rectangle). It is a list of plain layers (outlines filled with one straight gradient), the same on both sides (`annotate/glass.ts`, `crates/sc-annotate/src/glass.rs`) and tested on the same cases (`tests/fixtures/magnifier_glass.json`). Neither grows the canvas. On screen the shadow is left out while the view moves, as the shadows of the other shapes.

The geometry is one set of pure functions on each side (`annotate/magnifier.ts`, `crates/sc-annotate/src/magnifier.rs`), tested on the same cases (`crates/sc-annotate/tests/fixtures/magnifier_geometry.json`). On screen, `MagnifierItem.tsx` is a clipped, scaled group: one image of the picture behind the shape and a second drawing of the stack entries under it (`paintStack.ts`), 3 deep at most for magnifiers behind magnifiers (the exporter has no limit). That image (`PicturePatch`) is the picture's tiles with the image layers drawn in and then every redaction burned into the pixels (`annotate/patch.ts`), so no element of a magnifier holds a pixel a redaction hides, not even in the copy of the layer the web build exports (checked on real exports by `app/e2e/web-export.mjs`, and pixel by pixel on reduced levels by `annotate/patchCoarse.test.ts`). The web build's export waits for the magnifiers still reading their tiles (`annotate/patchPending.ts`), 8 s at most, then fails with a message rather than write one without its picture. In Rust, `magnify` in `raster.rs` copies only the pixels it needs; `render_over` draws on a transparent layer over a given picture, so the `Annotations` layer of an OpenRaster file and the overlay of a PDF page hold the same enlarged pixels as a flat export. Edited lines of a PDF page's own text are page content: under everything drawn on the page, so a magnifier shows them wherever it is in the list. Known difference: on screen the annotations behind a magnifier are drawn again as vectors (sharp), in exports they are enlarged pixels.

**Rotation** (rect, ellipse, triangle, highlight, text, marker, stamp, emoji). `rotation` is in degrees, clockwise on screen (y points down), the same convention as SVG `rotate(θ px py)` and tiny-skia `Transform::from_rotate_at(θ, px, py)`. Pivots, from model data only:

| Kind | Pivot |
|---|---|
| rect, ellipse, triangle, highlight | center of `bounds` |
| text | `position` (top-left of the first line box) |
| marker, stamp | `position` (disc center; a stamp label rotates with its disc) |
| emoji | `center` |

Arrows and pens have no `rotation`: rotating them moves their points (`start`, `end`, `via`, `via2`, `points`). Redactions are never rotated. A non-finite rotation is invalid geometry (skipped with a warning). The shadow is computed from the rotated silhouette and keeps falling straight down (offset (0, s) in document axes). SVG: the shadow filter sits on an outer, unrotated group; the rotation on an inner group.

**Finish.** Arrow, rect, ellipse, triangle, pen (except highlighter), text, marker, stamp and emoji get a halo and a soft drop shadow. Draw order: shadow, then halo, then body.

- **Halo color** = `outline` (default opaque white). Alpha 0 means no halo. The halo is drawn with the outline's own alpha.
  - Filled bodies (arrow polygon, circles, label pill, text glyphs) are stroked with width 2·o under the fill.
  - Stroked bodies (rect, ellipse, triangle, pen) are stroked first in the outline color with width w + 2·o, then in color with width w.
  - Joins and caps are round.
- **Halo width o:**
  - stroked shapes: max(1, 0.18·w)
  - arrow: max(1, 0.12·w)
  - text: 0.12·size
  - marker and stamp: max(1.5, 0.1·r)
  - emoji: max(1.5, 0.05·size)
- **Shadow:** the silhouette of halo ∪ body in black at alpha 0.35 × body alpha, offset (0, s), with a Gaussian blur of σ = s/2.
  - s = max(1, 0.12·w) for strokes and arrows, 0.06·size for text, 0.08·r for marker and stamp, 0.04·size for emoji.
  - SVG: `feDropShadow dx=0 dy=s stdDeviation=s/2`.
  - Rust: three box-blur passes approximating σ, computed only inside the annotation's bounds padded by 3·s. A shadow whose mask would exceed 16 MP is skipped with a warning; it is cosmetic.
- **Translucent colors:** when the body alpha is below 255, halo and body are rendered with an opaque body and composited together at the body alpha (SVG: group `opacity`). The halo never shows through the body.

**Arrow (v3: curved, tapered).** Every length below is in document px; w = stroke width.

- **Centerline** B(t), t = 0..1, from P0 = `start` to P2 = `end`, with 0, 1 or 2 bends:
  - No `via` (`via2` alone is ignored): a straight line.
  - `via`: the circular arc from P0 through `via` to P2, at constant speed. Its curvature is the same everywhere, so a strong bend stays smooth (one quadratic Bézier would fold into a sharp corner). When the three points are nearly on a line (|D| < 1e−3·m², with D twice the signed area of their parallelogram and m their largest distance), the quadratic Bézier with control point C = 2·via − (P0 + P2)/2 is used instead.
  - `via` and `via2`: three cubic Bézier curves P0 → `via` → `via2` → P2. They are the natural cubic spline of the four points: direction and curvature are continuous at the joins, and the curvature is 0 at both ends, so the head sits on a nearly straight part. Knot intervals are centripetal: h_i = √(distance between the points), at least 1e−3 of their sum (points on top of each other).
- **Arc length.** Sample B at t_k = k/64, k = 0..64. ℓ_0 = 0, ℓ_k = ℓ_{k−1} + |B(t_k) − B(t_{k−1})|, L = ℓ_64. Draw nothing if L < 1 or any input is not finite.
- **Frame at arc length s** (0 ≤ s ≤ L): find k with ℓ_k ≤ s ≤ ℓ_{k+1} (the first such k); t = t_k + (s − ℓ_k)/(ℓ_{k+1} − ℓ_k)/64 (t = t_k when the segment is empty). Point B(t). Unit tangent T = B′(t)/|B′(t)|; when |B′(t)| < 1e−9 use (P2 − P0)/|P2 − P0|. Normal N = (−T.y, T.x). For s < 0 use B(0) + s·T(0) (extension along the start tangent).
- **Mapping.** M(s, d) = B(t(s)) + d·N(s). The outline is defined in (s, d) space and mapped point by point.
- **Parameters.** h = min(max(3.6·w, 12), 0.6·L) head length; hw = 0.48·h head half-width; t1 = min(0.5·w, 0.8·hw) shaft half-width at the neck; t0 = min(max(0.5, 0.15·w), t1) at the tail; neck s_n = L − 0.75·h; barbs s_b = L − h.
- **Outline** (one closed polygon, filled non-zero), side σ = +1 then σ = −1:
  1. Shaft, i = 0..n: s = (i/n)·s_n, d = σ·(t0 + (t1 − t0)·(i/n)^0.7). n = 32, or 96 with two bends, whose turns can be tight.
  2. Back edge of the head, j = 1..8: quadratic Bézier in (s, d) from (s_n, σ·t1) via control (s_n − 0.05·h, σ·(t1 + hw)/2) to (s_b, σ·hw), at parameter j/8 (it bows toward the tip: swept barbs).
  3. Side of the head, j = 1..7: quadratic Bézier from (s_b, σ·hw) via control (L − 0.5·h, σ·0.56·hw) to (L, 0), at parameter j/8 (slightly convex).
  4. Tip (L, 0), once.
  - Order: side +1 steps 1, 2, 3; the tip; then side −1 steps 3, 2, 1 reversed (from near the tip back to the tail); then the tail cap: (−t0·sin(kπ/6), −t0·cos(kπ/6)) for k = 1..5 (a half circle behind the tail from the −1 side to the +1 side).
  - Total: 2·(n + 1 + 8 + 7) + 1 + 5 = 102 points, 230 with two bends.
- Rust: `arrow_outline(start, end, via, via2, width) -> Option<Vec<Point>>`. TS: `arrowOutline(start, end, via, via2, width): Point[] | null`. Parity fixture: `crates/sc-annotate/tests/fixtures/arrow_outline.json` (written by the Rust test with `UPDATE_FIXTURES=1`, checked by both test suites, tolerance 1e−6 px).
- **Drawing** (`annotate/arrowPath.ts`). The arrow tool turns the path of the pointer into 0, 1 or 2 bends, for the preview and the final arrow alike. The path is resampled evenly and measured against the straight line from start to end. One bend: the arc that encloses the same area with that line, when it is high enough (`BEND_LIMITS`: a share of the length, and a minimum in screen px, so the zoom and the picture's size do not matter). Two bends: only when the path has a clear bow on each side of the line. A shape already shown is kept a little below its limit, so the preview does not flicker. ⇧: always straight, at a snapped angle.
- **Document version.** A `.skitchcraft` file with a two-bend arrow is version 3 (an older app would draw it with one bend); without one (and without a triangle or a highlighted shape, version 4) a document keeps version 1 or 2.

**Draft style** (arrow, line, rect, ellipse, triangle, marker, stamp, pen, text; optional `draft`, issue #352). The shape is drawn as if by hand. `draft` is a seed: a whole number from 0 to 2^32 − 1; absent, or anything else, is a clean shape.

- The wobble comes from the seed and the size only, never from the position or the `id`: copies keep their look. It changes smoothly with the size, so nothing flickers during a resize.
- Arrow and line: one filled outline, its centerline swaying and its width uneven, along the same centerline as the clean one (one or two bends); both ends stay on the handles. Rect with sharp corners and triangle: one line per side, crossing at the corners. Rounded rect and ellipse: one line that does not close: it starts outside and ends past its start, inside, with a gap of min(1.9 × line width, 0.2 × shorter side) between the middles of both ends. It is thick at the top and the bottom and thin on the sides (0.56 to 1.12 × the line width), with flat ends. Marker disc, stamp disc and label pill: a wobbly outline; numbers, symbols and labels do not change.
- Pen: the line stays where it was drawn, only its width is uneven (0.7 to 1.14 × the line width), along the length from the start: what is drawn does not change while the stroke goes on. It is a set of outlines that overlap, filled together: a quad per piece of line, a disc at both ends and on each turn of 30° or more. The highlighter has no Draft style, and neither has a highlight. Smart draw: the clean shape keeps the seed of the free drawing.
- Chalk: border, body and shadow are drawn, then thinned by one shared tile (`assets/textures/chalk.png`, 256 × 256, only its alpha counts), and the picture shows through the gaps. The tile starts on the start of an arrow or a pen stroke, the corner of a box or the center of a disc, shifted by the seed, and turns with the shape. One of its pixels is clamp(line width / 10, 1, 2.5) px wide; without a line, the width is 0.12 × the shorter side (or the diameter). Under a number, symbol or label at least 65 % of the color stays, and the writing itself has no grain. `node scripts/chalk-texture.mjs` writes the tile; a change to it changes the look of saved documents.
- Writing: a text, the number of a marker and the label of a stamp are in Community Sans Bold (variable font, `wght` 700), with its own kerning. A letter it lacks is in the usual font, that letter only. A text has no chalk and no wobble: its seed changes nothing. An edited line of a PDF page keeps the page's font. TS: `app/src/annotate/handFont.ts`; Rust: `Typeface` in `crates/sc-annotate/src/text.rs`; both font files come from the same version (`assets/fonts/README.md`).
- The fill follows the wobbly edge; on an open line it stops at the inner end. Halo and shadow follow the drawn lines, with the widths above.
- A spotlight or a magnifier keeps its clean area (hole, enlarged picture, glass): its line is even, strays less than half its width (on a triangle, where a moved corner takes two slanted sides along, each point strays at most 0.22 × the width before that), and its ends cross instead of leaving a gap, so it always covers that edge.
- Handles, snapping, hit-testing and selection use the clean geometry. The grown canvas uses what is drawn (`drawnBounds`).
- TS: `app/src/annotate/draft.ts`. Rust: `crates/sc-annotate/src/draft.rs`. Parity fixture: `crates/sc-annotate/tests/fixtures/draft_shapes.json` (written with `UPDATE_FIXTURES=1`, checked by both test suites). Changing a formula or the order of the random draws changes the look of saved documents.
- No version bump: a reader that does not know the field draws the clean shape. The cloud sidecar does not carry it.

**Rect.** Rounded rectangle with corner radius min(cornerRadius, width/2, height/2). Fill first (if any), then the stroke, centered on the outline.

**Ellipse.** Inscribed in the bounds. Fill first, then stroke.

**Triangle.** Corners, before the rotation: (x + `apex`·width, y), (x + width, y + height), (x, y + height), with `apex` clamped to 0..1 (absent or not finite: 0.5). With `rotation` this gives every triangle. Fill first, then stroke, with round joins. It is never a magnifier. An image edit (flip, resize, perspective…) moves its three corners, then finds the box again (`triangleFrom` in `geometry.ts`). A document with one is version 4 (an older app does not know the kind).

**Highlight.** A rect, ellipse or triangle with `highlight: true`: only its area is drawn, in its stroke color (its fill color without a stroke) at alpha 115, normal source-over. No line, no halo, no shadow, no Draft style: these stay in the annotation and come back when `highlight` is turned off. It is never filled, a spotlight or a magnifier. A document with one is version 4 (an older app would draw the outline). In the cloud sidecar it is a `highlight` with its box. TS: `app/src/annotate/highlight.ts`.

The kind `highlight` (a rect with a `color`, drawn at `color.a`) is what older versions made; it is still read and drawn, and becomes a rect when its shape or fill choice changes. PDF link notes use it too.

**Pen.** Polyline through the points, width w, round joins and caps. With `highlighter: true`, the color keeps its own alpha and there is no halo and no shadow.

**Text.**

- Bold face. Font stack: Arial Rounded MT Bold, then Helvetica Neue, Segoe UI, Arial, DejaVu Sans, then any bold sans-serif. Fall back to regular only if no bold face exists.
- Lines split on `\n`, line height 1.25·size, left-aligned at position.x. The first baseline is at position.y + 0.8·size.
- Glyphs are filled with the color over the halo (outlines stroked at width 2·o).
- Optional background: a rounded rect (radius 0.25·size) at (x − 0.2·size, y − 0.2·size, maxLineWidth + 0.4·size, lines·1.25·size + 0.4·size), drawn before the text.

**Marker.** Filled circle of radius r with the finish. The number is white bold, font size 1.1·r, centered horizontally, baseline at position.y + 0.38·(1.1·r).

**Stamp.** Filled circle of radius r at position with the finish, then a white symbol. Symbol coordinates are unit coordinates, scaled by r and centered on position (y down):

- `check`: stroked polyline (−0.42, 0.02) → (−0.12, 0.32) → (0.44, −0.30), width 0.2·r, round caps and joins.
- `cross`: stroked lines (−0.32, −0.32) → (0.32, 0.32) and (−0.32, 0.32) → (0.32, −0.32), width 0.2·r, round caps.
- `heart`: filled path `M 0 0.42 C -0.1 0.34 -0.52 0.08 -0.52 -0.14 C -0.52 -0.38 -0.22 -0.48 0 -0.24 C 0.22 -0.48 0.52 -0.38 0.52 -0.14 C 0.52 0.08 0.1 0.34 0 0.42 Z`.
- `star`: filled 5-point star, outer radius 0.5, inner radius 0.21, first point straight up.
- `question` and `exclamation`: glyph `?` or `!`, white bold, font size 1.25·r, centered horizontally, baseline at position.y + 0.43·(1.25·r).

**Stamp icon** (optional `icon`, issue #282). The name of a bundled icon, drawn instead of `symbol`: one of the Fluent UI System Icons, Filled, 24 px, in `assets/icons/fluent-filled-24.json` (see `assets/icons/README.md` for the format, the upstream commit and what is left out). No version bump: a reader that does not know the field, or the name, draws `symbol`, which every stamp keeps.

- The icon's 24 × 24 grid is mapped to the square of side 1.2·r centered on position (`STAMP_ICON_BOX` in `app/src/annotate/geometry.ts`, `BOX` in `crates/sc-annotate/src/icons.rs`), and rotates with the stamp.
- Each part of the icon's path data (parts are separated by `|`) is filled on its own in white with the non-zero rule. The path data only uses absolute `M L H V C Z`.
- The interface loads the file on demand and draws nothing in the disc while it loads; the Rust renderer embeds the paths and reports `<id>: unknown icon <name>, built-in symbol drawn` when it falls back.
- An `icon` that is not a string (a file edited by hand) is no icon on both sides: the interface ignores it (`iconOf`), and the Rust model reads it as absent instead of refusing the annotation list.
- The web build exports by copying the page's annotation layer, so it first loads the icons and waits for the page to draw them (`stampIconsDrawn` in `app/src/lib/web/canvas.ts`); when they cannot be loaded, the export report carries a warning.

**Stamp label.** When `label` is non-null, it is drawn before the circle.

- Text: size ts = 0.62·r, white bold. Padding pad = 0.45·r.
- Pill: height 1.15·r, vertically centered on position.y, corner radius = height/2.
- Pill edges: the right edge is at position.x (the circle covers it). The left edge is at position.x − r − pad − textWidth − pad.
- The text starts at the pill's left edge + pad, with its baseline at position.y + 0.36·ts.
- The pill is filled (24, 24, 24, 255).
- Pill and disc share ONE shadow built from the union of their silhouettes. Then come both halos, then both bodies.
- An empty label means no label. Labels are truncated to 64 characters. Font sizes are clamped to the renderer's maximum.

**Emoji** (v3).

- `glyph` is an id from `assets/emoji/manifest.json` (lowercase hex code points joined by `-`, without `fe0f`); the artwork is `assets/emoji/<glyph>.svg` (Microsoft Fluent Emoji Flat, MIT). Rust embeds the same files at build time. An unknown glyph is skipped with a warning.
- The SVG's viewBox is fitted (`xMidYMid meet`) into the square of side `size` centered on `center`, then rotated by `rotation` around `center`. `size` must be finite and > 0.
- Halo: the union of the emoji's alpha mask and 16 copies translated by o·(cos 2πk/16, sin 2πk/16), k = 0..15, filled with the outline color (no halo when outline alpha is 0). Implementations may round the offsets to the nearest device pixel.
- Shadow: from the halo ∪ emoji silhouette, as above (s = 0.04·size).

**Redaction.**

- Applied to the base image before any other annotation (see render order). Never rotated.
- `solid`:
  - Bounds are snapped outward to whole pixels (floor x0/y0, ceil x1/y1) and clipped to the image.
  - The region is filled with opaque black (0,0,0,255) without anti-aliasing, overriding alpha.
  - The fill is verified right after the redaction pass (before any other annotation is drawn).
  - A solid redaction with non-finite or zero-area bounds fails verification.
- `pixelate`:
  - Same snapping as `solid`.
  - Block size max(4, ceil(min(|w|, |h|)/6)) (follows the smaller side), computed from the normalized, unclipped bounds (screen and export agree). It is clamped to the snapped region, and each block is replaced by its average.
  - Labeled *obscure (not secure)*.
  - The on-screen preview, including the live preview while dragging, may approximate the blocks from a coarse pyramid level.

**Crop** (export and copy only). An optional rect applied after every annotation is rendered and redactions are verified.

- Snapped outward to whole pixels and clipped to the image.
- An empty result is an `invalid` error.

```rust
pub struct FontSet { /* fontdb-backed; may be empty */ }
impl FontSet { pub fn system() -> FontSet; pub fn from_bytes(regular: Vec<u8>, bold: Option<Vec<u8>>) -> Result<FontSet, AnnotateError>; pub fn is_empty(&self) -> bool; }
pub struct RenderReport { pub drawn: usize, pub warnings: Vec<String>, pub redactions_verified: bool }
/// pixels: RGBA8 straight alpha (engine Raster convention), modified in place.
/// Pass 1: pixelate redactions, then solid redactions (each in array order), then verification of every solid one (every pixel == 0,0,0,255).
/// Pass 2: every other annotation (array order).
/// With an empty FontSet, text, marker numbers, stamp glyphs and labels are skipped with a warning; never panic.
/// More than 5,000 annotations is an error: annotations are never skipped silently, since a skipped redaction would leak pixels.
pub fn render(width: u32, height: u32, pixels: &mut [u8], annotations: &[Annotation], fonts: &FontSet)
    -> Result<RenderReport, AnnotateError>;
pub fn arrow_outline(start: Point, end: Point, via: Option<Point>, via2: Option<Point>, width: f64) -> Option<Vec<Point>>;
/// Ids of the embedded emoji artwork.
pub fn emoji_ids() -> impl Iterator<Item = &'static str>;
```

## sc-edit

Destructive image operations for the advanced commands (UI v2 top bar). Pure functions over `image::RgbaImage` (sRGB, straight alpha, orientation applied). Everything runs on-device; nothing is uploaded (see D11).

| Op | Behavior |
|---|---|
| `rotate { quarterTurns }` | Exact pixel rotation by 90·q degrees clockwise |
| `flip { axis }` | Exact mirror |
| `crop { rect }` | Rect snapped outward to whole pixels and clipped; empty → `invalid` |
| `extend { left, top, right, bottom }` | Grows the canvas and fills the new margins by content-aware synthesis (multi-scale PatchMatch from the original pixels, deterministic seed, seam feathered). Each margin ≤ 2× the image side on that axis; the result is capped at 64 MP (the fill's working memory is several times the output) |
| `upscale { factor }` | 2× or 4×: Lanczos3 on premultiplied alpha, then a mild unsharp mask. Not an ML model (see D11) |
| `perspective { quad }` | Maps the convex quad (TL, TR, BR, BL) to a rectangle of width max(|TR−TL|, |BR−BL|) and height max(|BL−TL|, |BR−TR|) (rounded), bicubic or bilinear sampling. Non-convex or degenerate → `invalid` |
| `redEye { eyes }` | At most 64 circles, each clamped to the image. Inside each circle, pixels whose red dominates (R clearly above max(G, B)) get R replaced by mean(G, B) and are darkened a little, with a feathered mask edge. Pixels outside the circles are untouched |
| `removeBackground { method }` | `vision`: Apple Vision foreground instance mask (macOS 14+), alpha × mask. `flat`: background color estimated from the border, flood fill from the border within an adaptive tolerance, 1–2 px feathered edge (works on plain backgrounds; notes a caveat otherwise). `auto`: vision when available, else flat. Unsupported method → `unavailable` |

- `detect_document(image) -> Option<(Quad, confidence)>`: on a downscaled copy (≤ 1024 px), edges + contours; the largest convex quadrilateral covering ≥ 20% of the image, corners in full-resolution px ordered TL, TR, BR, BL.
- Long operations (extend, upscale, perspective, removeBackground) take a progress callback and a cancel flag; canceling returns `Cancelled`.
- An output above the engine's `max_pixels` is `too_large`.
- Results are registered with `ImageStore::insert_derived` (sc-engine): the pixels are written losslessly to a session temp file in a private (0700) per-process directory, deleted on close, on app exit, and at the next launch if the app crashed, the pyramid is built from memory, and the LRU may evict and re-open it like any file. `ImageSummary.derived = true`, `path` = the temp file, `fileName` = the source document's file name.

## sc-folder

```rust
pub const SUPPORTED_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff"];
pub struct FolderEntry { pub path: String, pub name: String, pub size: u64, pub modified_ms: i64 } // Serialize camelCase
pub enum SortKey { Name, Modified, Size }      // serde lowercase
pub fn is_supported(path: &Path) -> bool;      // case-insensitive extension
/// Non-recursive; regular files (symlinks to files allowed); skips names starting with '.'.
/// Name: natural, case-insensitive ("img2" < "img10"). Modified/Size: newest/largest first, ties by name.
pub fn scan(dir: &Path, sort: SortKey) -> std::io::Result<Vec<FolderEntry>>;
/// Scan the parent folder of `file`; returns the index of `file` (compared after canonicalization).
pub fn siblings(file: &Path, sort: SortKey) -> std::io::Result<(Vec<FolderEntry>, Option<usize>)>;

pub struct ThumbCache { /* dir, max_bytes */ }
impl ThumbCache {
    pub fn open(dir: impl Into<PathBuf>, max_bytes: u64) -> std::io::Result<Self>;    // creates dir, 0700 on Unix
    /// Stable hex digest (blake3) of path|size|modified_ms|max_side|CACHE_VERSION. Never std's DefaultHasher.
    pub fn key(entry: &FolderEntry, max_side: u32) -> String;
    pub fn get(&self, entry: &FolderEntry, max_side: u32) -> Option<(Vec<u8>, &'static str)>;
    pub fn put(&self, entry: &FolderEntry, max_side: u32, bytes: &[u8], mime: &str) -> std::io::Result<()>; // atomic temp+rename
    pub fn get_or_create<E>(&self, entry: &FolderEntry, max_side: u32,
        generate: impl FnOnce() -> Result<(Vec<u8>, &'static str), E>) -> Result<(Vec<u8>, &'static str), E>; // cache I/O errors are non-fatal
    pub fn prune(&self) -> std::io::Result<u64>;   // delete oldest files until total <= max_bytes; returns bytes freed
}
```

## sc-app: Tauri commands

JS passes camelCase argument keys; Rust parameters are snake_case (Tauri's default mapping). Results are serde camelCase. Heavy work runs off the main thread (async commands plus `spawn_blocking`). A failed command rejects with `CmdError`.

| Command | Args (JS) | Returns |
|---|---|---|
| `open_image` | `{ path }` | `ImageSummary` |
| `close_image` | `{ docId }` | `null` |
| `list_folder` | `{ path, sort? }` (`'name'` default) | `FolderListing`. A file path lists its parent folder and sets `selectedIndex` |
| `preload_images` | `{ paths }` | `null`. Fire-and-forget, at most 2 concurrent |
| `export_flattened` | `{ docId, annotations, outPath, crop? }` | `ExportReport`. Refuses to write if a redaction fails verification; `crop` per the geometry rules |
| `copy_flattened` | `{ docId, annotations, crop? }` | `CopyReport`. Same pipeline as export, then puts the RGBA image on the system clipboard |
| `engine_stats` | `{}` | `EngineStats` |
| `take_initial_paths` | `{}` | `string[]`. Existing files/folders passed on the command line at launch, returned once (later calls return `[]`) |
| `edit_image` | `{ docId, op: EditOp }` | `EditResult { summary, notes }`. Runs a [sc-edit](#sc-edit) op on a blocking thread and registers the result with `insert_derived`. One edit at a time (`busy`); cancellable (`cancelled`) |
| `detect_document` | `{ docId }` | `DocumentQuad { quad: Quad \| null, confidence }` |
| `edit_capabilities` | `{}` | `EditCapabilities { removeBackground: ('vision' \| 'flat')[], maxPixels }` |
| `cancel_edit` | `{}` | `null`. Cancels the running edit, if any |

Event `edit-progress` (`{ fraction: 0..1, stage: string }`) is emitted to the main window while an edit runs, at most 20 times per second. `EditOp`, `EditResult` and friends are defined in `app/src/lib/types.ts`.

```ts
interface LevelInfo { width: number; height: number; cols: number; rows: number }
interface ImageSummary {
  docId: number; path: string; fileName: string; format: string; fileSize: number;
  width: number; height: number; tileSize: number; levels: LevelInfo[];      // levels[0] = full resolution
  exifOrientation: number; iccProfile: string | null; colorConverted: boolean;
  sourceBitDepth: number; hasAlpha: boolean;
  timings: { decodeMs: number; orientMs: number; colorMs: number; pyramidMs: number; totalMs: number };
  memoryBytes: number; fromCache: boolean;
  derived?: boolean;                                                         // v3: result of edit_image
}
interface FolderEntry { path: string; name: string; size: number; modifiedMs: number }
interface FolderListing { listingId: number; folder: string; entries: FolderEntry[]; selectedIndex: number | null }
interface ExportReport { outPath: string; width: number; height: number; renderMs: number; encodeMs: number;
                         bytes: number; redactionsVerified: boolean; warnings: string[] }
interface CopyReport { width: number; height: number; renderMs: number; redactionsVerified: boolean; warnings: string[] }
interface EngineStats { openImages: number; residentBytes: number; budgetBytes: number;
                        tilesServed: number; avgTileMs: number; thumbsServed: number; avgThumbMs: number }
interface CmdError { code: 'not_found' | 'unsupported' | 'too_large' | 'decode_failed' | 'io' | 'invalid' | 'redaction_failed'
                         | 'cancelled' | 'busy' | 'unavailable';
                     message: string }
```

## sc-app: `sc` URI protocol

- **Base URL:** `convertFileSrc('', 'sc')` without the trailing slash. That is `sc://localhost` on macOS and `http://sc.localhost` on Windows.
- **`GET /tile/{docId}/{level}/{col}/{row}`:** returns 200 with `application/octet-stream`. The body is a raw RGBA8 tile (straight alpha). Size: w = min(T, levelWidth − col·T), h likewise.
- **`GET /thumb/{listingId}/{index}`:** returns 200 with `image/jpeg` or `image/png`. The longest side is at most 256 px. Thumbnails come from the disk cache.
- **Every response** carries `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`. Errors are 400/404/500 with a text/plain message.
- Uses `register_asynchronous_uri_scheme_protocol`; no work runs on the main thread. At most 4 thumbnails generate concurrently (memory bound). Tiles are not limited, because they are cheap copies.
- URLs carry ids and indexes only, never file paths ([D9](../decisions.md)).

## UI (app/)

- **Backend interface:** IPC calls, `fetchTile(docId, level, col, row, signal) → ArrayBuffer` and `thumbUrl(listingId, index)`.
  - `TauriBackend` implements it with `invoke` and the `sc` protocol.
  - `MockBackend` is used automatically outside Tauri, with a visible "MOCK" badge. It synthesizes a large procedural image, a fake folder and thumbnails, so the UI can be developed and screenshot-tested in a plain browser.
- **Renderer:**
  - WebGL2 draws textured quads. Painter's order goes from the coarsest level to the target level, and only intersecting tiles are drawn, so something is always visible while finer tiles load.
  - Rendering happens on demand through `requestAnimationFrame`, not in a continuous loop.
  - Tiles are uploaded as straight alpha and premultiplied in the shader. Transparent regions sit on a checkerboard.
  - The texture cache is an LRU with a byte budget; visible tiles are never evicted.
  - The fetch queue puts coarse levels first, then tiles nearest the center. It runs at most 6 requests in flight and aborts tiles that are no longer wanted.
- **Level choice:** `L = clamp(floor(log2(1 / (scale · dpr))), 0, levels − 1)`, where `scale` is CSS px per image px.
- **Zoom semantics:** 100% means 1 image px per device px. Fit is shrink-only.
- **Input:** see [docs/ui/skitch-style.md](../ui/skitch-style.md) (UI v2: wheel zoom, pinch and rotation gestures, control mode, keyboard).
- **Annotations:** an SVG overlay whose `<g>` uses the view transform, drawn in document space following the geometry rules above.

## Self-test mode

Automated end-to-end proof that the real app opens an image, serves tiles over `sc://` (CSP, CORS, `http://sc.localhost` on Windows) and draws them with WebGL2.

- **Enable:** set env `SC_SELFTEST=<output.json>` and pass an image path, for example `SC_SELFTEST=out.json skitchcraft photo.jpg`. A watchdog writes `{"ok":false,"error":"timeout"}` and exits with code 2 after 90 s.
- **Commands:** `selftest_enabled() -> bool`, `selftest_report({report})`. The report command writes the pretty JSON, then exits with 0 if `report.ok` is true, else 1.
- **Flow:** once the initial open yields an `ImageSummary`, `app/src/selftest.ts` runs a transport probe (`fetchTile`, concurrency 6, every coarsest-level tile plus up to 16 level-0 tiles around the center, body length must equal w·h·4), then a render probe when WebGL2 exists (wait up to 20 s for the loader to go idle, force a draw, `readPixels` a 4×4 grid in the same task). Then an edit probe: `edit_image` with a quarter turn, check the derived document's size and fetch one of its tiles, then close it.
- **Report:** `ok`, `platform`, `webgl2`, `renderer`, `image`, `openMs`, `engineTimings`, `transport`, `render` (null without WebGL2), `edit` (`ms`, `width`, `height`, `derived`, `tileBytes`), `engineStats`, `errors`.
- **`ok`:** transport has 0 failures and more than 0 tiles, either WebGL2 is missing (reported, not a failure) or `render.nonBackgroundRatio` ≥ 0.9, and the edit probe produced a derived document with a non-empty tile.
- **Mock:** `?selftest=1` enables it in the browser; the report is shown in `<pre id="selftest">`.
- **CI:** the native job runs it on the 100 MP bench JPEG, appends the JSON to the step summary and uploads it with the bench artifact.

## Defaults and budgets

| Setting | Default |
|---|---|
| Image store budget | 1.5 GiB (`SC_MEMORY_BUDGET_MB` overrides) |
| Max pixels per image | 268,435,456 (16384²) |
| GPU tile cache | 384 MiB |
| Thumbnail size / disk cache / concurrency | 256 px / 512 MiB / 4 |
| Preload | next and previous image, at most 2 concurrent |

## Instrumentation

- `ImageSummary.timings` and `engine_stats` feed a HUD that shows frame time, fps while interacting, level, tiles loaded/pending, GPU cache size, open time and resident memory.
- `sc-bench` produces the headless numbers for both OSes; see [validation-plan.md](validation-plan.md).
