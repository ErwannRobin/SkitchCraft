# Phase 0 prototype — architecture and contracts

This is the contract between modules in the Phase 0 prototype ([D1](../decisions.md)). If code deviates from it, change this file in the same commit.

**Goal:** validate the riskiest foundations: open a large JPEG or PNG, display it smoothly, navigate a folder, render annotations on screen and in a flattened export, all measured on macOS and Windows.

**Out of scope:** final visual design, editing, layers, ORA I/O, capture, SQLite, installers, cloud.

## Layout

| Path | Package | Responsibility |
|---|---|---|
| `crates/vw-engine` | `vw-engine` (lib) | Decode, EXIF orientation, ICC→sRGB, tile pyramid, image store with memory budget, thumbnails, encode |
| `crates/vw-annotate` | `vw-annotate` (lib) | Annotation model (serde), CPU rasterizer (tiny-skia) for flatten/export, redaction verification |
| `crates/vw-folder` | `vw-folder` (lib) | Folder scan, sort, sibling navigation, thumbnail disk cache |
| `crates/vw-bench` | `vw-bench` (bin) | Synthetic test images plus headless measurements, output as Markdown/JSON |
| `app/` | `vw-ui` (npm) | React + TS UI, WebGL2 tile renderer, annotation overlay, mock backend |
| `app/src-tauri` | `vw-app` | Tauri 2 shell: commands, `vw` URI protocol, wiring |

Dependency rules:

- `vw-engine`, `vw-annotate` and `vw-folder` do not depend on each other or on Tauri.
- `vw-bench` depends on `vw-engine` only.
- `vw-app` wires everything together.

## Conventions

- **Raster:** RGBA8, sRGB-encoded, straight (non-premultiplied) alpha, tightly packed rows (stride = width × 4), EXIF orientation already applied.
- **Document space:** pixel coordinates of the oriented full-resolution image. Origin top-left, +x right, +y down, floating point. All annotation geometry is stored in document space.
- **Pyramid:** level 0 is full resolution. Level n+1 is `ceil(w/2) × ceil(h/2)` of level n, built with an alpha-weighted 2×2 box filter (averaging premultiplied values, so no halos). The last level fits in one tile; there is always at least one level.
- **Tiles:** T = 512. Tile `(level, col, row)` covers x ∈ [col·T, min((col+1)·T, levelWidth)) and the same for y. Edge tiles are smaller.
- **Paths:** UTF-8 strings over IPC. Canonicalize with `dunce::canonicalize`, which avoids `\\?\` verbatim paths on Windows.

## vw-engine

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

## vw-annotate

The JSON shape is shared by Rust (`#[serde(tag = "kind", rename_all = "camelCase")]`) and TypeScript:

```ts
type Point = { x: number; y: number };                                // document px
type Rect  = { x: number; y: number; width: number; height: number }; // width, height >= 0
type Color = { r: number; g: number; b: number; a: number };          // 0..255
type Stroke = { color: Color; width: number };                        // width in document px
type Annotation =
  | { kind: 'arrow';     id: string; start: Point; end: Point; stroke: Stroke }
  | { kind: 'rect';      id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null }
  | { kind: 'ellipse';   id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null }
  | { kind: 'text';      id: string; position: Point; content: string; color: Color; size: number; background: Color | null }
  | { kind: 'marker';    id: string; position: Point; number: number; color: Color; radius: number }
  | { kind: 'highlight'; id: string; bounds: Rect; color: Color }                 // color.a = opacity
  | { kind: 'redaction'; id: string; bounds: Rect; method: 'solid' | 'pixelate' }
  | { kind: 'pen';       id: string; points: Point[]; stroke: Stroke };
```

### Geometry rules

Both renderers must follow these rules so the screen matches the export.

- **Draw order** is array order. A redaction applies to everything composited before it; later annotations draw over it.
- **Arrow** (w = stroke width, d = end − start, L = |d|, u = d/L, n = (−u.y, u.x)):
  - Draw nothing if L < 1.
  - Head length h = min(max(4w, 12), L). Base B = end − u·h.
  - Shaft: line from start to B, width w, round cap at start.
  - Head: filled triangle (end, B + n·h/2, B − n·h/2).
- **Rect / ellipse:** fill first, then the stroke, centered on the outline. The ellipse is inscribed in the bounds.
- **Highlight:** filled rect, normal source-over at `color.a`.
- **Text:**
  - Font stack: Arial, then Helvetica, Segoe UI, DejaVu Sans, any sans-serif.
  - Lines split on `\n`, line height 1.25·size, left-aligned at position.x.
  - First baseline at position.y + 0.8·size.
  - Optional background rect: (x − 0.2·size, y − 0.2·size, maxLineWidth + 0.4·size, lines·1.25·size + 0.4·size).
- **Marker:** filled circle of radius r at position. White bold number, font size 1.1·r, centered horizontally, baseline at position.y + 0.38·(1.1·r).
- **Pen:** polyline through points, width w, round joins and caps.
- **Redaction `solid`:**
  - Bounds are snapped outward to whole pixels (floor x0/y0, ceil x1/y1) and clipped to the image.
  - Filled with opaque black (0,0,0,255) without anti-aliasing; this overrides alpha.
- **Redaction `pixelate`:** same snapping; block size max(16, ceil(max(w, h)/8)), each block replaced by its average. Labeled *obscure (not secure)*.
- **On-screen preview** of pixelate may be a hatched placeholder; only the export pixelates.

```rust
pub struct FontSet { /* fontdb-backed; may be empty */ }
impl FontSet { pub fn system() -> FontSet; pub fn from_bytes(regular: Vec<u8>, bold: Option<Vec<u8>>) -> Result<FontSet, AnnotateError>; pub fn is_empty(&self) -> bool; }
pub struct RenderReport { pub drawn: usize, pub warnings: Vec<String>, pub redactions_verified: bool }
/// pixels: RGBA8 straight alpha (engine Raster convention), modified in place.
/// Each solid redaction is verified right after it is filled (every pixel == 0,0,0,255).
/// With an empty FontSet, text and marker numbers are skipped with a warning; never panic.
pub fn render(width: u32, height: u32, pixels: &mut [u8], annotations: &[Annotation], fonts: &FontSet)
    -> Result<RenderReport, AnnotateError>;
```

## vw-folder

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

## vw-app: Tauri commands

JS passes camelCase argument keys; Rust parameters are snake_case (Tauri's default mapping). Results are serde camelCase. Heavy work runs off the main thread (async commands plus `spawn_blocking`). A failed command rejects with `CmdError`.

| Command | Args (JS) | Returns |
|---|---|---|
| `open_image` | `{ path }` | `ImageSummary` |
| `close_image` | `{ docId }` | `null` |
| `list_folder` | `{ path, sort? }` (`'name'` default) | `FolderListing`. A file path lists its parent folder and sets `selectedIndex` |
| `preload_images` | `{ paths }` | `null`. Fire-and-forget, at most 2 concurrent |
| `export_flattened` | `{ docId, annotations, outPath }` | `ExportReport`. Refuses to write if a redaction fails verification |
| `engine_stats` | `{}` | `EngineStats` |
| `take_initial_paths` | `{}` | `string[]`. Existing files/folders passed on the command line at launch, returned once (later calls return `[]`) |

```ts
interface LevelInfo { width: number; height: number; cols: number; rows: number }
interface ImageSummary {
  docId: number; path: string; fileName: string; format: string; fileSize: number;
  width: number; height: number; tileSize: number; levels: LevelInfo[];      // levels[0] = full resolution
  exifOrientation: number; iccProfile: string | null; colorConverted: boolean;
  sourceBitDepth: number; hasAlpha: boolean;
  timings: { decodeMs: number; orientMs: number; colorMs: number; pyramidMs: number; totalMs: number };
  memoryBytes: number; fromCache: boolean;
}
interface FolderEntry { path: string; name: string; size: number; modifiedMs: number }
interface FolderListing { listingId: number; folder: string; entries: FolderEntry[]; selectedIndex: number | null }
interface ExportReport { outPath: string; width: number; height: number; renderMs: number; encodeMs: number;
                         bytes: number; redactionsVerified: boolean; warnings: string[] }
interface EngineStats { openImages: number; residentBytes: number; budgetBytes: number;
                        tilesServed: number; avgTileMs: number; thumbsServed: number; avgThumbMs: number }
interface CmdError { code: 'not_found' | 'unsupported' | 'too_large' | 'decode_failed' | 'io' | 'invalid' | 'redaction_failed';
                     message: string }
```

## vw-app: `vw` URI protocol

- **Base URL:** `convertFileSrc('', 'vw')` without the trailing slash. That is `vw://localhost` on macOS and `http://vw.localhost` on Windows.
- **`GET /tile/{docId}/{level}/{col}/{row}`:** returns 200 with `application/octet-stream`. The body is a raw RGBA8 tile (straight alpha). Size: w = min(T, levelWidth − col·T), h likewise.
- **`GET /thumb/{listingId}/{index}`:** returns 200 with `image/jpeg` or `image/png`. The longest side is at most 256 px. Thumbnails come from the disk cache.
- **Every response** carries `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`. Errors are 400/404/500 with a text/plain message.
- Uses `register_asynchronous_uri_scheme_protocol`; no work runs on the main thread. At most 4 thumbnails generate concurrently (memory bound). Tiles are not limited, because they are cheap copies.
- URLs carry ids and indexes only, never file paths ([D9](../decisions.md)).

## UI (app/)

- **Backend interface:** IPC calls, `fetchTile(docId, level, col, row, signal) → ArrayBuffer` and `thumbUrl(listingId, index)`.
  - `TauriBackend` implements it with `invoke` and the `vw` protocol.
  - `MockBackend` is used automatically outside Tauri, with a visible "MOCK" badge. It synthesizes a large procedural image, a fake folder and thumbnails, so the UI can be developed and screenshot-tested in a plain browser.
- **Renderer:**
  - WebGL2 draws textured quads. Painter's order goes from the coarsest level to the target level, and only intersecting tiles are drawn, so something is always visible while finer tiles load.
  - Rendering happens on demand through `requestAnimationFrame`, not in a continuous loop.
  - Tiles are uploaded as straight alpha and premultiplied in the shader. Transparent regions sit on a checkerboard.
  - The texture cache is an LRU with a byte budget; visible tiles are never evicted.
  - The fetch queue puts coarse levels first, then tiles nearest the center. It runs at most 6 requests in flight and aborts tiles that are no longer wanted.
- **Level choice:** `L = clamp(floor(log2(1 / (scale · dpr))), 0, levels − 1)`, where `scale` is CSS px per image px.
- **Zoom semantics:** 100% means 1 image px per device px. Fit is shrink-only.
- **Input:**
  - Wheel or two-finger scroll pans; Ctrl/Cmd + wheel, or pinch, zooms around the cursor.
  - Dragging pans (in View mode, or with Space held in Annotate mode). Double-click toggles Fit and 100%.
  - Keys: ←/→ previous/next, Cmd/Ctrl+0 fit, Cmd/Ctrl+1 actual size, Cmd/Ctrl+= and Cmd/Ctrl+− zoom, Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z undo/redo, Cmd/Ctrl+O open.
- **Annotations:** an SVG overlay whose `<g>` uses the view transform, drawn in document space following the geometry rules above.

## Self-test mode

Automated end-to-end proof that the real app opens an image, serves tiles over `vw://` (CSP, CORS, `http://vw.localhost` on Windows) and draws them with WebGL2.

- **Enable:** set env `VW_SELFTEST=<output.json>` and pass an image path, for example `VW_SELFTEST=out.json vw-app photo.jpg`. A watchdog writes `{"ok":false,"error":"timeout"}` and exits with code 2 after 90 s.
- **Commands:** `selftest_enabled() -> bool`, `selftest_report({report})`. The report command writes the pretty JSON, then exits with 0 if `report.ok` is true, else 1.
- **Flow:** once the initial open yields an `ImageSummary`, `app/src/selftest.ts` runs a transport probe (`fetchTile`, concurrency 6, every coarsest-level tile plus up to 16 level-0 tiles around the centre, body length must equal w·h·4), then a render probe when WebGL2 exists (wait up to 20 s for the loader to go idle, force a draw, `readPixels` a 4×4 grid in the same task).
- **Report:** `ok`, `platform`, `webgl2`, `renderer`, `image`, `openMs`, `engineTimings`, `transport`, `render` (null without WebGL2), `engineStats`, `errors`.
- **`ok`:** transport has 0 failures and more than 0 tiles, and either WebGL2 is missing (reported, not a failure) or `render.nonBackgroundRatio` ≥ 0.9.
- **Mock:** `?selftest=1` enables it in the browser; the report is shown in `<pre id="selftest">`.
- **CI:** the native job runs it on the 100 MP bench JPEG, appends the JSON to the step summary and uploads it with the bench artifact.

## Defaults and budgets

| Setting | Default |
|---|---|
| Image store budget | 1.5 GiB (`VW_MEMORY_BUDGET_MB` overrides) |
| Max pixels per image | 268,435,456 (16384²) |
| GPU tile cache | 384 MiB |
| Thumbnail size / disk cache / concurrency | 256 px / 512 MiB / 4 |
| Preload | next and previous image, at most 2 concurrent |

## Instrumentation

- `ImageSummary.timings` and `engine_stats` feed a HUD that shows frame time, fps while interacting, level, tiles loaded/pending, GPU cache size, open time and resident memory.
- `vw-bench` produces the headless numbers for both OSes; see [validation-plan.md](validation-plan.md).
