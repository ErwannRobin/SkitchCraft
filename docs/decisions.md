# Engineering decisions — Phase 0 baseline

Decisions taken on top of the [PRD](PRD.md). Each one names what would make us revisit it.

## Guidance this baseline follows

1. **Prototype the image engine before designing the whole interface.** Large-image rendering, decoding, color management and memory usage are the most consequential technical uncertainties. Validate them on both operating systems early.
2. **Treat OpenRaster compatibility as a deliberate product boundary.** Document exactly what survives round-tripping; text and vector annotations are rasterized when saved.
3. **Keep cloud sharing out of the first engineering milestone.** Hosting, auth, permissions, billing and bandwidth are a separate product.

The first deliverable is therefore a **two-platform technical prototype**: open a large JPEG or PNG, display it smoothly, navigate a folder, demonstrate basic annotation rendering.

---

## D1 — Milestone 1 is the Phase 0 technical prototype

- **In:** decode/display/zoom/pan of large JPEG and PNG; folder navigation with thumbnails; annotation rendering on screen and in a flattened export; measurements on macOS and Windows.
- **Out:** final visual design, editing tools, layers, ORA I/O, screen capture, SQLite, installers, cloud (PRD Module K), accounts, telemetry.
- Contract and layout: [phase0/prototype-architecture.md](phase0/prototype-architecture.md). Exit criteria: [phase0/validation-plan.md](phase0/validation-plan.md).

## D2 — Rendering: Rust tile pyramid, WebGL2 compositing in the WebView

- Rust decodes and owns a multi-resolution pyramid of 512 px RGBA8 tiles. The UI draws tiles with **WebGL2**, which is GPU-backed in both WKWebView (macOS) and WebView2 (Windows).
- Tiles cross the process boundary through an **asynchronous custom URI protocol** (`vw://`) as raw RGBA, never through JSON IPC.
- The renderer only consumes a tile source (level sizes + `fetchTile`). The document model and engine know nothing about WebGL, so a native backend can replace it.
- **Why:** compositing a native wgpu surface with a WebView is platform-specific (z-order, transparency, resize sync, DPI) and would dominate Phase 0. WebGL2 is the lowest-risk GPU path on both platforms.
- **Revisit:** if p95 frame time exceeds 16.7 ms while panning or zooming a 100 MP image, or tile delivery stalls visibly on either reference machine. Then spike a native wgpu surface behind the same tile-source interface.
- **Status (2026-11-05):** CI shows WebView2 custom-protocol throughput as the leading Windows risk (about 15 MB/s on a 2-vCPU runner). See [validation-plan.md](phase0/validation-plan.md#2026-11-05--ci-runners-both-oses-commit-4363fb4).

## D3 — Codecs: pure-Rust decoders + Little CMS; libvips deferred

- One decode entry point in `vw-engine`, backed by the `image` crate (zune-jpeg, png, image-webp, gif, bmp, tiff). ICC to sRGB conversion uses Little CMS (`lcms2`, MIT).
- **libvips is deferred** because of native DLL distribution on Windows, LGPL relinking obligations and build complexity. It stays a candidate behind the same decode boundary if benchmarks show gaps, especially JPEG DCT-scaled decoding for thumbnails.
- HEIC/AVIF are not in Phase 0. PRD §5 requires a codec and licensing audit first.

## D4 — Color: normalize to 8-bit sRGB in Phase 0

- Pipeline: decode, apply EXIF orientation, convert any embedded ICC profile to sRGB (perceptual intent). Untagged images are assumed to be sRGB.
- Display: the WebGL canvas holds sRGB. macOS color-manages it to the display profile; Windows generally does not.
- **Known losses, to measure:** wide-gamut (Display P3, Adobe RGB) sources are gamut-mapped to sRGB, 16-bit sources are reduced to 8-bit, and pyramid downsampling averages in sRGB space.
- **Revisit:** wide-gamut canvas output (`drawingBufferColorSpace = "display-p3"`) and linear-light downsampling in Phase 1 if the validation corpus shows visible differences.

## D5 — Memory model and budgets

- Level 0 is decoded RGBA8 in RAM; the pyramid adds about 33%.
- Hard per-image cap: 2^28 px (about 268 MP, roughly 1.4 GB including the pyramid).
- Open images live in an LRU store with a byte budget (default 1.5 GiB). The active image is never evicted; neighbors are preloaded inside the budget.
- GPU textures sit in a bounded LRU (default 384 MiB). Thumbnail generation is limited to 4 concurrent decodes.
- Image bytes are served with `Cache-Control: no-store`, so they never land in the WebView's HTTP cache (privacy, PRD §6.3).
- **Revisit:** images above the cap need region or tiled decoding (libvips, or format-native tiling for TIFF and JPEG restart markers). That is out of scope for Phase 0.

## D6 — Annotations: document-space geometry, two renderers, one set of rules

- Geometry lives in document space: pixels of the oriented full-resolution image.
- **On screen:** an SVG overlay transformed by the view matrix. It stays crisp at any zoom and gives cheap hit-testing.
- **Export:** a CPU rasterizer in Rust (`tiny-skia`) is the source of truth for pixels.
- Shared geometry rules (arrowheads, markers, text baseline) are written down in the contract so both renderers agree. Text cannot be pixel-identical across font engines; parity is checked visually.
- **Redaction:**
  - Bounds are snapped outward to whole pixels and painted without anti-aliasing.
  - The fill is verified in the output buffer before any file is written.
  - Only `solid` counts as secure redaction. Pixelate and blur are labeled "obscure", because known techniques can partially reverse them.

## D7 — Layered documents are OpenRaster only

No proprietary project format. The exact boundary is in [openraster-compatibility.md](openraster-compatibility.md):

- Annotations and text are rasterized on save.
- Redactions are burned into every layer beneath them.
- Undo history is not saved.

## D8 — Cross-platform validation from the first commit

- CI runs a macOS and Windows matrix: tests, `vw-bench` and the app build. Benchmark tables go to the job summary.
- A Windows executable is uploaded as an artifact for manual smoke tests.
- CI runners are virtualized, so their numbers are indicative only. Reference-machine numbers are recorded in [phase0/validation-plan.md](phase0/validation-plan.md).

## D9 — Process boundary and privacy

- File paths enter the app only through user actions: file dialog, drag-and-drop and, later, file associations.
- The WebView never puts file paths in protocol URLs. It addresses images by document id and thumbnails by listing index.
- The app makes no network requests.
- The thumbnail cache lives in the per-user app cache directory (0700 on Unix).

## D10 — Workspace layout and naming

- Crates are split per module (`vw-engine`, `vw-annotate`, `vw-folder`, `vw-bench`) and are independent of Tauri. `vw-app` (Tauri) wires them together.
- `vw` ("visual workspace") is an internal codename until the product name is chosen. Bundle identifier `dev.visualworkspace.prototype` is a placeholder.

## D11 — Advanced image commands run on-device; ML models are a later decision

The product owner asked for advanced commands in the top bar (remove background, upscale, replace, crop, extend, straighten, red-eye). The PRD lists "AI image generation or editing" as out of the first release and keeps cloud features out, so this prototype ships them **on-device only**, with honest labels:

- **Remove background:** Apple Vision foreground mask on macOS 14+ (built into the OS, no download). Elsewhere, an edge flood fill that works on plain backgrounds; the UI names the method used.
- **Upscale:** Lanczos3 plus a mild unsharp mask. Not an ML model.
- **Extend:** content-aware fill (PatchMatch) from the image's own pixels. Not generative.
- **Straighten, red-eye, rotate, flip, crop, replace:** classic image processing.
- **Open question:** true ML upscaling and generative extension need a runtime (for example ONNX Runtime with Core ML / DirectML) plus models whose licences allow commercial use (for example Real-ESRGAN, BSD-3; LaMa, Apache-2.0), downloaded on demand. The alternative is a cloud API, which conflicts with D9 and the PRD. Choosing between them is a product decision.

## D12 — Image edits produce derived documents; rotation is an edit

- Every destructive edit returns a new document (`edit_image`), backed by a lossless temp file so the memory budget (D5) still holds: the LRU can evict it and re-open the file.
- The UI keeps image edits in the same undo history as annotations. Each step records the image it shows, and annotations are mapped through the edit's point transform (affine, or a homography for perspective).
- The trackpad rotation gesture rotates the view live and, on release, snaps to the nearest quarter turn and applies a `rotate` edit (as in Preview). Free-angle straightening uses the straighten tool.
- Derived documents that no undo step references any more are closed, which deletes their temp files.
