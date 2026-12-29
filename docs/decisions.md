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
- Tiles cross the process boundary through an **asynchronous custom URI protocol** (`sc://`) as raw RGBA, never through JSON IPC.
- The renderer only consumes a tile source (level sizes + `fetchTile`). The document model and engine know nothing about WebGL, so a native backend can replace it.
- **Why:** compositing a native wgpu surface with a WebView is platform-specific (z-order, transparency, resize sync, DPI) and would dominate Phase 0. WebGL2 is the lowest-risk GPU path on both platforms.
- **Revisit:** if p95 frame time exceeds 16.7 ms while panning or zooming a 100 MP image, or tile delivery stalls visibly on either reference machine. Then spike a native wgpu surface behind the same tile-source interface.
- **Status (2026-11-05):** CI shows WebView2 custom-protocol throughput as the leading Windows risk (about 15 MB/s on a 2-vCPU runner). See [validation-plan.md](phase0/validation-plan.md#2026-11-05--ci-runners-both-oses-commit-4363fb4).

## D3 — Codecs: pure-Rust decoders + Little CMS; libvips deferred

- One decode entry point in `sc-engine`, backed by the `image` crate (zune-jpeg, png, image-webp, gif, bmp, tiff). ICC to sRGB conversion uses Little CMS (`lcms2`, MIT).
- **libvips is deferred** because of native DLL distribution on Windows, LGPL relinking obligations and build complexity. It stays a candidate behind the same decode boundary if benchmarks show gaps, especially JPEG DCT-scaled decoding for thumbnails.
- HEIC/AVIF were not in Phase 0. PRD §5 requires a codec and licensing audit first. Superseded by D19 for HEIC.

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

- CI runs a macOS and Windows matrix: tests, `sc-bench` and the app build. Benchmark tables go to the job summary.
- A Windows executable is uploaded as an artifact for manual smoke tests.
- CI runners are virtualized, so their numbers are indicative only. Reference-machine numbers are recorded in [phase0/validation-plan.md](phase0/validation-plan.md).

## D9 — Process boundary and privacy

- File paths enter the app only through user actions: file dialog, drag-and-drop and, later, file associations.
- The WebView never puts file paths in protocol URLs. It addresses images by document id and thumbnails by listing index.
- The app makes no network requests.
- The thumbnail cache lives in the per-user app cache directory (0700 on Unix).

## D10 — Workspace layout and naming

- Crates are split per module (`sc-engine`, `sc-annotate`, `sc-folder`, `sc-bench`) and are independent of Tauri. `sc-app` (Tauri) wires them together.
- `sc` stands for SkitchCraft (formerly the internal codename `vw`, "visual workspace"): crate prefix `sc-`, URI scheme `sc://`, env vars `SC_*`. Bundle identifier is `com.skitchcraft.mac` (based on the owned domain skitchcraft.com; registered for the Mac App Store).

## D11 — Advanced image commands run on-device; ML models are a later decision

The product owner asked for advanced commands in the top bar (remove background, upscale, replace, crop, extend, straighten, red-eye). The PRD lists "AI image generation or editing" as out of the first release and keeps cloud features out, so this prototype ships them **on-device only**, with honest labels:

- **Remove background:** Apple Vision foreground mask on macOS 14+ (built into the OS, no download). Elsewhere, an edge flood fill that works on plain backgrounds; the UI names the method used.
- **Upscale:** Lanczos3 plus a mild unsharp mask. Not an ML model.
- **Extend:** content-aware fill (PatchMatch) from the image's own pixels. Not generative.
- **Straighten, red-eye, rotate, flip, crop, replace:** classic image processing.
- **Open question:** true ML upscaling and generative extension need a runtime (for example ONNX Runtime with Core ML / DirectML) plus models whose licenses allow commercial use (for example Real-ESRGAN, BSD-3; LaMa, Apache-2.0), downloaded on demand. The alternative is a cloud API, which conflicts with D9 and the PRD. Choosing between them is a product decision.

## D12 — Image edits produce derived documents; rotation is an edit

- Every destructive edit returns a new document (`edit_image`), backed by a lossless temp file so the memory budget (D5) still holds: the LRU can evict it and re-open the file.
- The UI keeps image edits in the same undo history as annotations. Each step records the image it shows, and annotations are mapped through the edit's point transform (affine, or a homography for perspective).
- The trackpad rotation gesture rotates the view live and, on release, snaps to the nearest quarter turn and applies a `rotate` edit (as in Preview). Free-angle straightening uses the straighten tool.
- Derived documents that no undo step references any more are closed, which deletes their temp files.

## D13 — Capture uses the operating system's own pickers

- macOS: `screencapture` (region, window, the display under the pointer), with the Screen Recording permission checked and requested through CoreGraphics. Windows: GDI for the screen, the system Snipping overlay for window and region, with the result read from the clipboard.
- **Why:** the native picker handles multiple monitors, high-DPI and permissions, it feels at home (PRD §6.5), and it is far less code than our own overlay.
- **Cost:** on Windows the overlay owns the mode choice, and canceling is only detected by a timeout. Our own overlay (Skitch-style crosshair with a loupe) can replace it later; scrolling and delayed capture stay out of scope (PRD §4.3).
- **Update (issue 223), region captures:** the system pickers do not tell which area was picked, so it could not be offered again. A region is now picked on the app's own overlays, those of a region recording (`rec-region-<n>`), on macOS, Windows and Linux X11. The next region capture outlines the last area: a click on it or Enter captures exactly the same pixels again, a drag on it moves it (same size, on its screen), a drag outside it picks another. Esc takes it away, a second Esc cancels; the next capture offers the last captured area again. It is kept in memory only, and not offered when its screen is gone, moved or changed size. On Wayland, `slurp` outlines the last area and a click picks it; desktops with only their own tool (GNOME, KDE) cannot offer it. X11 without a compositor keeps the system's picker too (our transparent overlay would be black there). After the capture the app comes to the front, also with Enter, which on macOS is a global shortcut and does not activate it as a click does.
- **Update (issue 313), every capture:** pictures and videos now share the same pickers. A window is outlined and clicked on the region overlays, and with several screens the one to capture is clicked (`rec-screen-<n>`), as for a recording. The screen stays live while picking (no frozen picture). Space goes from an area to a window and back, as in the macOS picker (screenshots only). While an area is dragged, Shift gives it the nearest common shape (1:1, 4:3, 3:2, 16:9, 2:1, either way round, in whole pixels, the shapes of the crop tool) and Space held moves it; both work for a recording too. On macOS a picked window is captured alone, without its shadow, even behind others (`screencapture -l`); elsewhere the picture is that part of the screen. Settings ▸ Capture ▸ "Choose what to capture with the system's own tool" (`capture.systemPicker`, off) brings the system's pickers back; it is a fallback to remove once the overlays have proved themselves. Wayland and X11 without a compositor keep the system's picker.
- **Update (issue 222), timed captures:** they use the app's pickers too, before the countdown: pick the area, the window or the screen, then open the menu or the tooltip while the countdown runs (picking after it would close them). The countdown shows in the middle of what was picked, circled in pink (at the top of the screen when the system's picker comes after it), with an outline around what will be captured (it follows a window that moves, and is not in the picture), and Esc or a click on it cancels. A window is then captured as that part of the screen, where the window is at the end of the countdown, on macOS too: its menus and tooltips are windows of their own, which `screencapture -l` leaves out. Where only the system's picker works, or when the setting asks for it, the countdown still comes first, because that tool picks and captures in one go.
- **Update, "Capture sized window" and "Record sized window":** the window is clicked on the same picker, which shows the size next to the window's name: names repeat, and a window is easier to recognize on screen. The sheet keeps a list of the windows by name, for one that others cover (it cannot be clicked); "Click it on the screen" is its first choice. Only windows that can be resized are offered, and Space does not go to an area. Where the overlays cannot be used (X11 without a compositor), the list is the only way.

## D14 — Saving flat images is exporting; recovery snapshots protect unsaved work

- ⌘S writes to the item's last save target, otherwise it asks like Save As. The original file is replaced only after an explicit confirmation (PRD §9.5).
- While anything is unsaved, versioned recovery snapshots (annotations plus the pixels of edited, captured or pasted images) are written to the app data directory. After a crash, the next launch offers to restore them. Closing or quitting with unsaved work asks first.
- Undo history is never persisted (PRD §9.4). ORA "Save in place" arrives with layers in wave 2.

## D15 — SQLite holds application metadata

`rusqlite` (bundled SQLite) stores recent files, preferences (JSON values), recovery sessions, and the favorites and thumbnails tables from PRD §10. No image bytes are stored. Pure UI conveniences, such as the panel open state and the wheel mode, may stay in `localStorage`.

## D16 — Native menu on macOS only; menu ids are command ids

- The macOS menu bar mirrors the command registry: every item id is a registry id, and the window runs it through the same enable rules as ⌘K.
- WebKit gives key equivalents to the page first and only passes a key to the menu when the page did not handle it (`preventDefault`). So JS shortcuts and menu accelerators never both fire.
- Windows and Linux have no system frame: the app draws its own title bar with the same menus (`TitleBar.tsx`, `windowsMenu.ts`), whose items run through the same routing.

## D17 — Color adjustments are destructive edits with a GPU preview

Brightness, contrast, saturation, exposure and temperature produce a derived document like every other edit (D12). The canvas previews them live in the tile shader. The formulas are normative and shared by Rust and the shader ([p0-completion.md](p0-completion.md#adjustments-normative)). Adjustment layers stay out of scope (PRD §3.1).

## D18 — One document session per window

Each window (`main`, `w<N>`) has its own document, folder listing, undo history and recovery session. The image engine and the database are shared. Window-specific events go to the calling window only. File-open events from the OS go to the focused window.

## D19 — More open formats: pure Rust where we can, the system's codecs for HEIC and RAW

- **Pure Rust, every system:** ICO, TGA, OpenEXR, Radiance HDR and QOI through the `image` crate; JPEG XL through
  `jxl-oxide` (MIT / Apache-2.0, rendered in sRGB with `lcms2`); Photoshop through `psd` (MIT / Apache-2.0).
- **PSD is open-only and flattened:** the composite stored in the file ("Maximize compatibility"), 8-bit RGB or gray.
  CMYK, Lab, 16/32-bit and `.psb` give a clear "unsupported" message. Layers are not imported.
- **GIMP's XCF is open-only and flattened, by our own reader** (`crates/sc-engine/src/xcf.rs`): the file keeps no
  flattened copy, so the visible layers are stacked like GIMP does (masks, groups, pass-through, opacity, most modes;
  GIMP 2.10's modes in linear light, the legacy ones in sRGB). Every version, color model and precision is read. The
  HSV / LCH modes are close, not exact; Erase, Color erase, Merge and Split give an "unsupported" message.
- **EXR and HDR are linear light:** values are clipped at 1.0, then the sRGB curve is applied. No tone mapping.
- **HEIC / HEIF and camera RAW use the system decoder** (`crates/sc-oscodec`): ImageIO on macOS, WIC on Windows
  (Microsoft's HEIF + HEVC and Raw Image extensions). We ship no HEVC decoder (patents) and no RAW decoder (the Rust
  ones, `rawloader` and `rawler`, are LGPL-2.1).
- **RAW fallback:** when the system cannot develop the file (Linux, Windows without the extension), the largest JPEG
  preview the camera embedded is shown, turned by the RAW's orientation. Its size depends on the camera.
- **Linux has no HEIC:** opening one says the system has no decoder.
- **Revisit:** libheif (LGPL, plus an HEVC license) if Linux HEIC is wanted; a RAW pipeline if developing RAW files
  becomes a feature (PRD keeps "RAW photo development" out).

## D20 — SkitchCraft Cloud, stage 1: a public link with no account

Issue #243, stage 1. Details and status: `docs/cloud-implementation-progress.md`.

- **Explicit action only.** "Share link" publishes the current picture and copies its link. Nothing else uploads, and
  the app works the same offline. Desktop only (the browser build has no upload path).
- **What leaves the computer** is the flattened picture from the export pipeline (redactions burned in and verified),
  encoded as lossless WebP (PNG past 16383 px), then decoded again and compared with the verified pixels before upload:
  the check runs on the uploaded bytes. Encoded fresh from pixels, it has no EXIF, position or camera data; the server
  also keeps only an allow-list of blocks in any PNG, JPEG or WebP it receives (image data, color profile and color
  facts; nothing after the end of the image). Never the editable document. The optional sidecar (annotation kinds,
  places, colors, texts) leaves out anything the crop removed, in the app and again on the server, and holds nothing
  of a redaction but its place and method.
- **No account:** a 256-bit device key in the Keychain (macOS), the Credential Manager (Windows) or a private `0600`
  file in the app's data folder (Linux: no dependency on a Secret Service). The server stores only its SHA-256.
  Publications belong to an owner (a device now, an account later), so an account can claim them without changing
  any address.
- **Addresses:** canonical `/@<namespace>/<slug>` (an anonymous `u-…` namespace per device; slug = title words plus 8
  random characters, about 40 bits, so one link does not lead to the device's other slugs), permanent `/s/<id>` (10 random characters, ~58 bits). Raw file at
  `<page>.<ext>`, `<page>/raw` redirects to it. Former namespaces and slugs redirect (301). All resolve to one record.
- **Not private, not indexed:** anyone with a link sees the picture; pages and raw files send `noindex` (header and
  meta), `robots.txt` does not block them so crawlers can read that. Unfurls (Open Graph, Twitter, oEmbed) still work.
- **Storage:** Cloudflare D1 (records, rate limits, reports) and a private R2 bucket. Masters are content-addressed
  (`m/<sha256>`, one object for identical bytes); the rendition is master + recipe, and recipe `none` serves the
  master's own object. A watermark (stage 2) is a new recipe and rendition key: same address, new ETag.
- **Retention:** a served GET of the page or the raw file is a view and pushes the expiry 12 months ahead. The daily
  job marks unviewed ones `expired` (410), deletes their files 30 days later, and stops if a run would expire an
  abnormal share at once. Delete, expiry, removal and suspension answer 410 at every address at once, because every
  public request reads the status in D1 before serving.
- **Protections:** per-device, per-address (IPv6 by /64) and global daily-volume limits count attempts, refused ones
  included, before the body is read (a declared length is required); a per-picture daily ceiling covers the page and
  the file; nothing is stored until every check has passed. Addresses are kept only as an HMAC with the secret
  `SHARE_SALT` (the API does not run without it), events for 30 days. The limits are not atomic: Cloudflare rate
  limiting rules bound bursts. Moderation: remove, suspend an owner, block a file's hash (every copy goes).

## D21 — SkitchCraft Cloud, stage 2: accounts, the library and Pro

Issue #243, stage 2. Details and status: `docs/cloud-implementation-progress.md`.

- **Sign-in by an e-mail link, no password.** The app asks for a link (`POST /api/account/sign-in`) and shows a short
  code. The mail (Cloudflare Email Service) links to `/account/confirm`: a GET only shows the address, the device and
  the code, with a button; the POST of that button confirms. So a mail scanner that opens the link signs nobody in.
  The app polls `/api/account/sign-in/<id>` with its device key; only the device that asked can read or finish it. A
  link works once, for 30 minutes; requests are limited per address, per IP address and per device each hour.
- **The device key stays the credential.** Signing in does not add a token: the server points the device's key at the
  account. The first device to sign in becomes the account (its owner, namespace and addresses stay); a later device
  is merged into it (its publications move, its namespace becomes an alias, so no address changes). Signing out
  revokes the key and deletes it from the device; the account's pictures stay online. A device that never signs in
  stays a Free owner with its own quota.
- **Plans.** Free: 250 MB, a thin strip under each new picture ("Made with SkitchCraft · skitchcraft.com"), expiry
  after 12 months without a view. Pro: 50 GB, no strip, no expiry while subscribed. Storage counts active
  publications' bytes. Over quota, publishing answers 403 `quota_exceeded`; after a downgrade a 14-day grace keeps
  the Pro quota, and expiry dates are pushed at least 12 months ahead. Nothing is ever deleted because of a plan.
- **The strip is a recipe** (`strip-1`): a rendition `r/<hash>/strip-1` made with Cloudflare Images (border below,
  solid strip, text), same addresses, new ETag. A plan change re-renders the owner's pictures in the background and
  the daily job reconciles the rest. If Images fails, the plain picture is served (fail-open) and the job tries again.
  Stage 1 publications are exempt (`watermark_exempt`): pictures shared before stage 2 never get a strip.
- **Payment with Stripe**, no SDK: Checkout (monthly or yearly subscription) and the customer portal open in the
  browser; the plan follows webhooks only (signature checked, events deduplicated, the subscription re-read from
  Stripe each time). Active, trialing and past_due count as Pro. Admins can also give or remove Pro.
- **Mac App Store build:** sign-in and the library only. The `web-purchase` cargo feature (default on, off with
  `--no-default-features`) hides the buy and manage buttons and refuses `cloud_billing_page`; Pro bought elsewhere
  works.

## D22 — SkitchCraft Cloud: full sync and the web library

Details and status: `docs/cloud-implementation-progress.md` ("Full sync and the web library").

- **Full sync is a share mode.** "Picture only" (the default) uploads the picture as before. "Full sync" also uploads
  the editable file (`.skitchcraft`), since #287 (5.3 N) sent apart once the picture's link is ready, streamed as the
  raw body of `PUT /api/share/exports/<id>/document` (it was a `document` part of the same POST). The default is a
  setting (Settings, Share link); the export sheet can pick the other mode for one share. The first full sync asks
  once for consent.
- **Redactions are burned in, also in the editable file.** The app renders every annotation up to the last redaction
  into the picture, checks that the redactions hold, and keeps only the later annotations editable. What a redaction
  hides never leaves the computer. Pixels cropped out stay in the file (it is private).
- **Only the owner gets the editable file back**: `GET /api/share/exports/<id>/document` with the device key, or from
  the web library. Visitors of the link see the picture only. The file is stored at `d/<id>.skitchcraft` in R2,
  counts toward the storage quota, and is erased with its link. Sharing the same picture again with full sync
  replaces the file. Plans: Free and Pro alike, up to 100 MB per file.
- **The full list lives on the web.** The app shows a short preview (6 most recent links, copy, open, and "Edit" for a
  full sync, which downloads the file and opens it). "Open the full library" opens `/library` on skitchcraft.com: every
  picture with its details (dates, views, size, expiry, strip, editable file), search, sort, rename, delete, downloads,
  and the account box (plan, storage, Pro buttons, sign out).
- **Web sign-in, two ways.** From the app: `POST /api/account/web-link` (device key) returns a one-time link valid 5
  minutes. By e-mail: for accounts only; the page answers the same whether the address has an account or not; the
  link works once for 30 minutes and signs in only on the POST of its page (as D21). The click that confirms the
  app's own sign-in (`/account/confirm`, D21) also signs that browser in: to the address's account, or, with none yet,
  to the device that asked (it becomes the account when the app polls; the session follows a merge). The session is a cookie
  `__Host-sc_library` (HttpOnly, Secure, SameSite=Lax, 30 days); the server keeps only its hash. Every change is a
  POST checked against the page's own origin. The daily job deletes sign-in links after a day and ended sessions.

## D23 — SkitchCraft Cloud: the launch (issue #287)

Issue #287 turns the cloud of D20–D22 into a product to release. Plan and status: `docs/cloud-launch-progress.md`;
every decision and guess, in order: `docs/cloud-launch-decisions.md`; the contract: `docs/cloud-compatibility.md`.
Decided by the owner on 18 and 19 December 2026:

- **The contract freezes at the release.** The next release is the first app that talks to the service, so every
  field, error code, address and file format it uses must keep working for every version released in the last 24
  months, and any version still used by more than 2 % of the devices that publish in a week. Until the release,
  changing the contract is free. The service sends every figure, plan, feature switch and site address
  (`GET /api/share/config`); the app writes none of them. `/cloud` is permanent: the app holds it as `CLOUD_URL`.
- **Vocabulary.** "Share link", "Cloud library" (app) and "Library" (web), "editable copy" (replaces "full sync"),
  "the SkitchCraft strip", plans Free and Pro; one glossary per language (`docs/i18n/cloud-glossary.md`). No outside
  review of the translations: we write and check them ourselves.
- **The full library comes back to the app** (changes D22's "the full list lives on the web"): a file explorer with
  List, Details and Preview views, nested folders (depth from the service, 5 to start) and tags, the same on Free
  and Pro, and the same in the web library. Tags are known by their name in URLs.
- **Signing in** also accepts the mail's 6-digit code typed in the app, next to the link. Accounts can be deleted
  (GDPR, App Store guideline 5.1.1).
- **A `skitchcraft://` deep link** opens a chosen picture in the app ("Open in SkitchCraft" on the web), the account
  and the library.
- **Upload shape.** The picture keeps its single request; the editable copy is sent apart, streamed, 90 MB at most.
  Upload sessions wait for video.
- **Plans.** Free: 250 MB, the strip under new pictures, expiry after 12 months without a view. Pro: €3.99 a month or
  €39 a year, 50 GB, no strip, no expiry while subscribed. No trial: Free is the trial. Pro launches with these three
  benefits; nothing of the later stages is brought forward. A higher plan, **Studio** (€9.99 a month, €99 a year,
  500 GB), is listed by the service but shown and sold only once its Stripe prices exist. Plans are an open list:
  an app draws as many as the service lists, in its order.
- **A Pro owner's share page keeps the "Made with SkitchCraft" block**: never in the picture, always on the page.
- **The site.** `/cloud` is the product page (the rules of D20–D22 stay on it, under "The rules"); `/pricing` draws
  the plans from the service; `/terms` holds the terms of the service and the paid plans, refunds, VAT and the
  Digital Services Act contact point. No page says that SkitchCraft has no account or no server any more.
- **Status.** The owner keeps the status page elsewhere; the service gives it `GET /api/health` and `GET /api/status`.
- **Release order.** The service's contract first, a beta build with free sharing only, a week of watching, the
  public release, then Pro switched on from the service (no app release) after a real payment and refund.

## D24 — Scrolling capture: the app scrolls the area and stitches the grabs (macOS first, advanced mode)

Scrolling capture, out of scope for the first release (PRD §4.3, D13), now exists on macOS in advanced mode (`sc_capture::scroll`).

- The user drags the area that scrolls on the app's region overlays (the same ones as Capture ▸ Region). A frame then marks the area (just outside it, so the grabs never show it; clicks and the wheel go through), and a panel beside it shows the picture as it grows, with Done and Cancel (Esc cancels too).
- **The app scrolls by itself:** it puts the pointer over the area, turns the wheel (CoreGraphics events) by half of the moving height, waits until the content is still, matches, and goes on until nothing moves any more. Then the picture opens and the pointer gets its place back. A step that does not line up is undone and tried again with half the distance.
- **The user can always take over:** moving the mouse stops the scrolling, and the user goes on by hand until Done. The same happens when the content does not follow the wheel, and from the start without Accessibility access (needed to send wheel events, as for "Capture sized window"); the panel then offers to open System Settings.
- The grabs come from a ScreenCaptureKit stream (up to 60 frames a second, macOS 12.3+). `screencapture -R` was too slow: a hand scroll moved more than the area between two grabs. A grab that does not line up adds nothing, and the next ones are matched against the last grab that did. The picture stops growing at 30 000 pixels.
- Stitching is plain pixel matching, without the operating system's help. Rows that stay the same at the top and the bottom, and columns that stay the same, are left out. The rest is cut in 8 vertical strips, each row of each strip gets a hash, and the shift that lines up the most hashes gives how far the content moved; so an animation in one strip does not spoil the others. Two grabs are joined in the middle of the rows they share, so a see-through header or a floating button is in the picture once.
- **Cost:** what floats in the middle of the area is repeated at every step, and a page where most of the content moves by itself cannot be matched. Windows and Linux (X11) can follow with their own grabs and wheel events (`scroll::Surface`); the panel, the driving and the stitching are not tied to macOS.

## D25 — The Windows app ships its own ffmpeg (LGPL)

Recording on Windows needs ffmpeg, and **Install for me** ran a hidden `winget install`. Avast blocked the app for it (`IDP.Generic`, its behavior monitor; the installer is not code-signed either). The installer now brings a small `ffmpeg.exe` (under 10 MB), and the app installs nothing.

- **Our own build of the official source**, made by `scripts/release/ffmpeg-windows.sh` (MinGW-w64, the archive's SHA-256 is pinned): only the parts the app uses, no network, no outside library. Ready-made builds are ten times bigger, and their exact source is harder to offer.
- **LGPL 2.1 or later**: no `--enable-gpl` (so no libx264), no `--enable-nonfree`. ffmpeg stays a separate program, SkitchCraft stays MIT. The license and a notice are installed in the `ffmpeg` folder, About names FFmpeg, and every release uploads the exact source (`ffmpeg-<version>-skitchcraft-source.tar`) next to the installer. Never remove one of the three.
- **H.264 is encoded by Windows** (Media Foundation, `h264_mf`), so we ship no H.264 encoder. Where Windows has none (N editions), the recording is MPEG-4 part 2. The build still decodes H.264 and encodes AAC with ffmpeg's own code. HEVC is left out, for its patent licenses: annotating an HEVC video needs an installed ffmpeg.
- **An installed ffmpeg comes first**: it reads and writes more formats, and the user can replace ours. Rotating WebM, MKV and AVIF still needs one.
- **Open:** a lawyer's view on the H.264 and AAC patents; code signing (docs/beta.md, step 5), which is what antivirus programs trust most.

## D26 — Backdrop: a look around the picture, kept as a property of the document (issue #228)

**Image ▸ Backdrop…** puts padding around the picture, filled with a color or a two-color gradient, with a drop shadow and rounded corners (`sc_annotate::backdrop`, `app/src/backdrop/`).

- **A property, not pixels.** The backdrop is one value of the document (`backdrop` in `.skitchcraft/document.json`, in the history and in recovery snapshots), like the crop: it can be changed or removed at any time, and one undo step covers each change. It is applied when the picture leaves the app.
- **Order.** Annotations past the picture grow the canvas, redactions are verified, the crop cuts, and the backdrop goes around what is left. The corners and the shadow are the picture's: the crop when there is one (it cuts the annotations too), else the picture's own rectangle. When annotations pass the picture's edge, the canvas grown for them is not the picture: the padding goes around it, and what they draw outside the picture lies on the backdrop, uncut (`PictureBox` in Rust, the `canvas` argument of `backdropLayout`). Inside the picture's rectangle the rounded corners cut everything, annotations included. On screen only committed annotations are cut: the drawing in progress, the selection frame and handles and the text box are never cut. The backdrop is hidden while the crop tool or an edit mode is open: those work on the picture itself.
- **Sizes follow the picture.** Padding and corner radius are a percentage of the picture's shorter side (0–50; the picture's, not the grown canvas's); the shadow is one strength (0–100) that sets its blur (12 % of the shorter side at full strength), its downward offset (4 %) and its opacity (20–60 %). A Retina capture and a 1× capture of the same window get the same look.
- **One geometry, two painters.** `Backdrop::geometry` (Rust, the export) and `backdropGeometry` (TypeScript, the preview and the web build) are the same pure function, checked against the same vectors (`crates/sc-annotate/tests/fixtures/backdrop_geometry.json`). The shadow is a CSS `box-shadow` (Gaussian, sigma = blur / 2, drawn only outside the picture and clipped at the frame) and the gradient a CSS `linear-gradient(angle)`, so the preview is plain CSS under the canvas and the export paints the same thing. The export blurs the shadow in strips of rows, keeps only the columns near the two ends of the picture (the shadow is the same in every column between them), and works at a reduced resolution when the blur is wide: its two buffers stay under 8 MiB each for every picture the app opens (D5), however wide or tall.
- **One path out.** The backdrop travels inside the `pad` value that Save, Export, Copy, drag-out, the size estimate, the send targets and the cloud upload already pass to `render_pipeline`: no output has a path of its own. A layered export (`.ora`) gets a `Backdrop` layer under the others. The notes of a share page are moved by the padding.
- **Left out.** PDF pages, animations and videos have no backdrop (the command is off there). The picture itself as a blurred background, and capturing a window with its own shadow, are not part of this.
- **Document version.** A `.skitchcraft` file is written as version 2 only when it has a backdrop, and as version 1 otherwise: an app that only knows version 1 refuses a version 2 file ("saved by a newer SkitchCraft") instead of dropping the backdrop and saving over it. The rule for any later addition is the same: write the lowest version that can read the document. What a version reads is fixed: a document whose `backdrop` is present but cannot be read (a fill of an unknown kind, a color that is not one) is refused with the same message, in the desktop app and in the web build, so a new kind of fill needs a higher version.

## D27 — Pin to screen: a snapshot in a window of its own, above the other windows

File ▸ Pin to Screen (⇧⌘P, issue 226) shows the picture in a small window without a frame that stays above the other apps (`app/src-tauri/src/pin.rs`, `app/src/pin`).

- **A snapshot.** The pin is the flattened picture as an export would write it (annotations, crop, grown canvas) at the moment it is pinned. Later edits do not change it; pin again for a new one. Several pins can be open.
- **Memory.** The window reads a PNG through the `sc` protocol (`/pin/<N>`, for its own window only), not a data URL. A picture over 8192 px or 36 million pixels is reduced first; Copy and Save give what the pin shows.
- **A helper window.** `pin-<N>` is not a workspace: it does not count for the Dock, the menu icon, the session or "the last window closed", and has its own capability file. Pins stay open when the workspace windows close; the app quits with its last window, a pin included. Screen captures and recordings show them, like any window on screen.
- **Where it shows.** Always on top on every system, on the virtual desktop where it was opened. Its pin button (**Show on every desktop**) keeps it at the same place on all of them. macOS: every Space, full-screen apps too (`CanJoinAllSpaces`; `FullScreenAuxiliary` is always on). Windows: no taskbar button, and the tool window style for every desktop, as Windows has no public call for it. Linux: X11 only; a Wayland compositor decides by itself, and does not let a window move itself (drag it; the arrow keys do nothing there).
- **Option bar.** The ⋯ button (left) shows or hides a small bar with two sliders only: size (marks at 25, 50, 75, 100, 150, 200 and 300 %) and opacity (25, 50, 75 and 100 %). The marks are evenly spaced and the sliders snap to them. The bar is over the top of the picture, which does not move; the window grows, down and to the right, only when it is smaller than the bar. The top left corner stays when the bar opens and when the size slider is dragged, so nothing moves under the pointer. The buttons are solid, so they read on any picture; the pin button turns blue with a full icon when it is on. Size marks that would make the pin larger than the screen are struck out.
- **Gestures and keys.** Drag anywhere to move, wheel to resize around the center (the ratio is kept; from 64 px to the screen, at most 8 times), ⌥ / Alt + wheel to fade (25 % to 100 %), double-click or Esc to close. Each has a key (+ / −, [ / ], arrows, 1 for the real size) and a line in the system menu the pin opens (right-click, the Menu key or M), with Copy and Save. Opacity is the picture's, drawn by the page in a see-through window; where a window cannot be see-through (Linux without a compositor) the pin has no opacity.
- **macOS menu bar.** While a pin has the keyboard, Close and Save of the menu bar act on the pin, and the commands that would change the picture of a workspace behind do nothing.
- **Not done:** pinning right after a capture. It needs a new setting and a path that skips the editor; it can follow.

## D28 — Languages: one document, one version per language (issue #258)

**Image ▸ Languages…** gives a picture several languages: the same annotations, one text per language in each text annotation and, when needed, one base picture per language (`app/src/languages/`).

- **The languages are data of the document, in an invisible note.** A `highlight` of no size with `languages` (`main`, `others`, `pictures`) sits in the annotation list, as the link notes of a PDF page do. So the undo history, the `.skitchcraft` file, recovery and forks carry it with no path of their own, and no renderer knows about it.
- **The list always reads in the language shown.** A text's `content` is what is on screen; `texts` holds the other languages. Drawing, picking, editing and exporting do not change. Showing another language rewrites the whole history (`showLanguage`) and is neither an undo step nor a change to save. Files, comparisons and fingerprints use the main language (`mainForm`).
- **A text with no translation follows the main one**, and goes on following it. The panel counts them.
- **The picture of a language replaces the main one**, it is never a layer on top: redactions then cover its own pixels, and are verified on it, in each export. It must have the size of the main picture, as the annotations are placed in its pixels. Image edits change the main picture only; when they change its size, the panel says so, and the export of all languages refuses to start.
- **Export all languages** writes `shot.en.png`, `shot.fr.png`… in a folder, with the format of the export settings. It asks before it replaces files.
- **Document version 5**, only with this note (the rule of D26).
- **Cloud.** The link is the main version. The other languages that have a text or a picture of their own follow in the background, each a publication tied to the main one (`base_id`, `lang`). There is one share page: it shows the version in the visitor's language, else the English one, else the main one. The raw address of the picture stays the main version's. The versions are not in the lists, count in the storage, and end with the main one. An editable copy with a redaction leaves out the pictures of the languages: the redaction is only burned into the main picture.
- **Limits.** Text labels of stamps are not translated. A text has the same place and size in each language. PDF pages, animations and videos have one language. Each language sent counts as an upload in the hourly limit (30).
