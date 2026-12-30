# PRD P0 completion — contracts (wave 1)

This document is the shared contract for finishing every remaining PRD **P0** item and the cheap P1 items next to them. Several people (agents) implement it in parallel with disjoint file ownership. Decisions: [D13–D17](decisions.md). Earlier contracts still apply: [prototype architecture](phase0/prototype-architecture.md), [UI v2](ui/skitch-style.md).

## Scope

| PRD item | Priority | Delivered by |
|---|---|---|
| Screenshot capture: full screen, window, region (§4.3, §15 "must ship") | P0 | `sc-capture`, `capture.rs`, capture UI |
| Configurable global capture shortcuts, conflict reporting (§4.3, §6.5) | P0 | `shortcuts.rs`, Settings sheet |
| Clipboard paste as a new image (§4.3) | P0 | `paste_image`, platform UI |
| macOS Screen Recording permission explained (§4.3, §6.5) | P0 | permission sheet |
| File associations, open from the OS (§3.1 View "Open image") | P0 | `tauri.conf.json`, `windows.rs` |
| Multiple images and windows (§4.2) | P0 | `new_window`, `list_paths`, multi-select open |
| Detect external changes; warn before overwriting a file changed by another app (§4.2) | P0 | `watch_paths`, `file_stat`, session UI |
| Reliable save and recovery: unsaved prompts, autosave recovery snapshots (§6.2, §9.5, §9.6, §15) | P0 | `sc-db`, `session.rs`, session UI |
| SQLite application metadata: recents, preferences, recovery sessions (§10) | arch | `sc-db` |
| Filled rectangle and ellipse (§3.1 Annotate) | P0 | annotate UI |
| Crop with common aspect ratios (§3.1 Edit) | P0 | annotate UI (crop tool) |
| Arbitrary straighten (§3.1 Edit "Rotate") | P0 | `rotateAngle` op + edit UI |
| Resize: pixel dimensions and proportional scaling (§3.1 Edit) | P0 | `resize` op + edit UI |
| Brightness, contrast, saturation (§3.1 Edit) | P0 | `adjust` op + edit UI + GPU preview |
| Exposure, color temperature (§3.1 Edit) | P1 | same `adjust` op |
| WebP export; JPEG/WebP quality settings (§5.1 policy) | P0 | `sc-engine` encode, export sheet |
| TIFF and BMP export; SVG open (§5.1) | P1 | `sc-engine` |
| Native macOS menus with standard shortcuts (§6.5) | platform | `menu.rs`, menu routing |

Out of this wave (wave 2, PRD P1): raster layers, brush/eraser/fill/selection, OpenRaster I/O, metadata inspector, grid view, comparison.

## Working rules

- Commit and translate as [CLAUDE.md](../CLAUDE.md) says (work-in-progress commits, clean history at the end).
- Rust builds use your own target dir under the ignored root `target/`: `CARGO_TARGET_DIR=target/agent-<name>`. Never create `target` folders anywhere else.
- Edit only the files you own (table below). If you need a change elsewhere, say so in your report instead.
- Other agents work at the same time. `cargo check -p sc-app` or `tsc` may show errors in files you do not own: ignore those, but leave none in yours.
- Done means: your crate or files build; `cargo fmt`; `cargo clippy --all-targets -- -D warnings` is clean for your crates; your tests pass; `npx tsc --noEmit` shows no errors in your files.
- Keep comments short and factual. Do not invent product names or use Skitch/Evernote names, logos or icon artwork.

| Owner | Files |
|---|---|
| **capture (Rust)** | `crates/sc-capture/**`, `app/src-tauri/src/capture.rs`, `app/src-tauri/src/shortcuts.rs` |
| **session (Rust)** | `crates/sc-db/**`, `app/src-tauri/src/session.rs` |
| **platform (Rust)** | `app/src-tauri/src/{files,windows,menu,lib}.rs`, `app/src-tauri/tauri.conf.json`, `app/src-tauri/capabilities/**`, `crates/sc-folder/**` |
| **edit (Rust)** | `crates/sc-edit/**`, `crates/sc-engine/**`, `app/src-tauri/src/commands.rs` |
| **annotate (UI)** | `app/src/annotate/**` except `transform.ts`; `app/src/ui/ToolPalette.tsx` |
| **edit (UI)** | `app/src/edit/**`, `app/src/annotate/transform.ts`, `app/src/viewer/**` |
| **session (UI)** | `app/src/App.tsx`, `app/src/session/**` (new), `app/src/ui/StatusBar.tsx`, `app/src/lib/shortcuts.ts`, `app/src/styles.css` |
| **platform (UI)** | `app/src/platform/**`, `app/src/ui/{commands,TopBar,EmptyState,ShortcutsSheet,storage}.ts(x)` and new files in `app/src/ui/`, `app/src/lib/backend.ts` |

`app/src/lib/types.ts`, `app/src/annotate/toolState.ts` and this document are the contract: change them only together with the integrator. Each UI area keeps its styles in its own CSS file (`edit.css`, `session/session.css`, `platform/platform.css`) and uses the design tokens from `styles.css`.

---

## Rust

### sc-capture (new crate)

API in `crates/sc-capture/src/lib.rs` (signatures are fixed): `capabilities()`, `permission()`, `request_permission()`, `open_permission_settings()`, `capture(mode, &cancel) -> Result<Option<RgbaImage>>` (`Ok(None)` = the user dismissed the picker), `clipboard_image() -> Result<Option<RgbaImage>>`.

**macOS**
- Capture with `/usr/sbin/screencapture -x` into a private temp file (0600, deleted after reading):
  - `screen`: `-D <n>`, where n is the 1-based index of the display under the mouse pointer in `CGGetActiveDisplayList` order. Fall back to the main display.
  - `window`: `-i -W -o` (interactive window picker, no shadow), with the system's own tool; otherwise the app's own overlays, then `-l <id> -o` (decision D13, update; a timed capture takes `-R`, to keep the menus).
  - `region`: `-i -s` (interactive selection), with the system's own tool; otherwise the app's own overlays, then `-R x,y,w,h` (decision D13, update).
  - Exit with no output file = the user canceled → `Ok(None)`. Poll `cancel` every 50 ms; when it is raised, kill the child and return `Cancelled`.
- Permission: `CGPreflightScreenCaptureAccess()` → `Granted` / `Denied`; `request_permission` calls `CGRequestScreenCaptureAccess()` (the OS prompts once per app), then re-checks. `capture` returns `PermissionDenied` without running the tool when preflight is false. Link CoreGraphics through `objc2-core-graphics` or a small `extern "C"` block.
- `open_permission_settings`: `open "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"`.
- `capabilities`: all three modes, `system_picker: true`.

**Windows**
- `screen`: GDI `BitBlt` (`SRCCOPY | CAPTUREBLT`) of the monitor under the cursor (`MonitorFromPoint` + `GetMonitorInfoW`), BGRA → RGBA with alpha forced to 255. The app is per-monitor DPI aware, so the result is in physical pixels.
- `window` and `region` with the system's own tool (otherwise the app's own overlays, then GDI: decision D13, update): launch the system Snipping overlay (`ShellExecuteW(... "ms-screenclip:" ...)`), then wait for the clipboard sequence number (`GetClipboardSequenceNumber`) to change and read the image. Poll every 100 ms, honor `cancel`, and time out after 120 s (→ `Ok(None)`). The overlay offers its own modes; say so in `notes`.
- Permission: `NotNeeded`. `capabilities`: all three modes, `system_picker: true`.

**Elsewhere:** `capabilities().modes` is empty; `capture` returns `Unavailable`.

**Clipboard:** `arboard` `get_image()`, RGBA8. No image → `Ok(None)`.

Use `windows-sys` for Win32 (features as needed). Unit-test what is portable (argument building, BGRA conversion, cancel handling); OS calls stay behind `#[cfg]`.

### sc-db (new crate)

SQLite through `rusqlite` (`bundled`). The database file is `<app data dir>/workspace.db`; migrations use `PRAGMA user_version`. Schema v1 follows PRD §10:

```sql
CREATE TABLE recent_files (id INTEGER PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, last_opened_at INTEGER NOT NULL,
  file_type TEXT, width INTEGER, height INTEGER);
CREATE TABLE favorites (id INTEGER PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE thumbnails (id INTEGER PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, cache_path TEXT NOT NULL,
  file_modified_at INTEGER, file_size INTEGER, width INTEGER, height INTEGER);
CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);  -- value = JSON
CREATE TABLE recovery_sessions (id TEXT PRIMARY KEY, source_path TEXT, recovery_path TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
```

Times are Unix milliseconds. `favorites` and `thumbnails` are created but unused in this wave. Recents keep the newest 50 rows. No image bytes ever go into the database.

**Recovery snapshots** (PRD §9.6) live in `<app data dir>/recovery/<session id>/`. The directory is 0700 where the OS supports it. Each holds:
- `manifest.json`, written atomically (temp file + rename): `{ "version": 1, "sessionId", "pid", "window", "createdMs", "updatedMs", "items": [RecoveryItem + "imageFile": "img-<docId>.png" | null] }`.
- `img-<docId>.png`: lossless PNG of the document's full image, written once per docId. Later saves reuse it; files no longer referenced are deleted.

A session is **orphaned** when its `pid` is not a running process (reuse the liveness check of `sc-engine`'s temp-dir purge, made public, or an equivalent). Sessions of live processes, including this one, are never listed. Sessions older than 30 days are deleted at startup. The crate API is the session agent's design; it takes RGBA pixels from the caller and never depends on `sc-engine`.

### sc-edit: new operations

JSON (`EditOp` in `types.ts`): `{op:"rotateAngle", degrees, fill:"crop"|"expand"}`, `{op:"resize", width, height}`, `{op:"adjust", exposure, temperature, brightness, contrast, saturation}`.

- **rotateAngle**: clockwise on screen, −45 ≤ degrees ≤ 45 (else `Invalid`). Bilinear sampling on premultiplied alpha, center to center. The output size is normative and mirrored by `rotateAngleDims` in `app/src/edit/editDims.ts`. With θ = |degrees| in radians, c = cos θ, s = sin θ:
  - `expand`: `ceil(w·c + h·s − 1e-6)` × `ceil(w·s + h·c − 1e-6)`; uncovered pixels are transparent.
  - `crop`: k = min(w / (w·c + h·s), h / (w·s + h·c)), output `max(1, floor(k·w + 1e-6))` × `max(1, floor(k·h + 1e-6))`, centered. Every output pixel is image content.
  - Point map: p′ = R(θ_signed)·(p − (w/2, h/2)) + (W′/2, H′/2), with x′ = c·dx − s·dy and y′ = s·dx + c·dy (screen y down). This is the same as `editPointMap`.
- **resize**: exact `width × height`, each in 1..=65 536, result ≤ `max_pixels`. Lanczos3; reuse the resampling code of `upscale`. Progress and cancel as in other long ops. Point map: scale by (W′/w, H′/h).
- **adjust**: see [Adjustments](#adjustments-normative). All zeros returns an identical copy. Use per-channel LUTs for exposure, temperature, brightness and contrast, then saturation per pixel; parallel with rayon.

Tests: dims for both fills at ±1°, ±10°, ±45° match the TS formula; resize to 1×1 and to max; adjust identity; each control monotonic; JSON round trip of all three ops.

### sc-engine: export formats and SVG

- `ExportFormat` gains `Webp { quality: Option<u8> }` (`None` = lossless), `Tiff` and `Bmp`. `export_format_for_path` maps `webp`, `tif`/`tiff` and `bmp`.
  - Lossless WebP uses the `image` crate. Lossy WebP uses `libwebp` through the `webp` crate. It is acceptable to ship lossless-only WebP if lossy does not build on both CI targets; report it if so.
  - JPEG and BMP flatten alpha onto white; TIFF and WebP keep alpha.
- **SVG open (P1):** `.svg` and `.svgz` decode through `usvg` + `resvg` (same versions as `sc-annotate`), with system fonts loaded once. Render at the intrinsic size × s, where s = max(1, 2048 / max side), capped so the longer side ≤ 8192. `format = "svg"`, `has_alpha = true`.

### sc-folder

- `is_supported` accepts `svg` and `svgz`.
- A file-system watcher wrapper over `notify` (non-recursive, debounced 300 ms per path) used by `files.rs`.

### sc-app commands (new)

Arguments are camelCase in JS. Errors are `CmdError { code, message }`; `permission_denied` is a new code. Window-targeted events go to the **calling** window (`emit_to(window.label())`); the UI listens with `getCurrentWebviewWindow().listen`. Global events use `emit`.

**Capture** (`capture.rs`, `shortcuts.rs`)

| Command | Returns | Notes |
|---|---|---|
| `capture_capabilities()` | `CaptureCapabilities` | |
| `capture_permission()` | `"granted"\|"denied"\|"notNeeded"` | never prompts |
| `request_capture_permission()` | same | macOS prompt, once per app |
| `open_capture_settings()` | `()` | |
| `capture_screen(mode, hideWindow, delay?, systemPicker?)` | `{ summary, blocked } \| null` | One at a time (`busy`). When `hideWindow`: hide the calling window, wait 250 ms, capture, then show and focus it again, **even on error**. The pixels become a derived document named `Screenshot YYYY-MM-DD at HH.MM.SS` (local time). `blocked` (macOS, Windows) = `"window"` or `"area"` when the captured window, or one that shows in the captured area, blocks screenshots. `null` = the user dismissed the picker. Errors: `blocked` (macOS: the window captured alone blocks screenshots, there is no picture), `permission_denied`, `unavailable`, `cancelled`, `io`. |
| `cancel_capture()` | `()` | |
| `paste_image()` | `ImageSummary \| null` | Derived document `Pasted image YYYY-MM-DD at HH.MM.SS`; `null` = no image on the clipboard |
| `capture_shortcuts()` | `ShortcutState` | |
| `set_capture_shortcuts(shortcuts)` | `ShortcutState` | Unregister all, register the new ones, save the pref `capture.shortcuts`. Failures go in `errors` (not an Err). |

Global shortcuts use `tauri-plugin-global-shortcut`, installed in `shortcuts::setup`. At startup, register the saved shortcuts or the defaults:
- macOS: screen ⌘⇧1 (`CommandOrControl+Shift+1`), region ⌘⇧2, window none.
- Windows: screen `Ctrl+PrintScreen`, region `Shift+PrintScreen`, window none.

On press (`ShortcutState::Pressed` only) emit `capture-shortcut { mode }` to the focused workspace window. If no window is focused, use the last focused one; if every window is hidden or minimized, show and focus `main` first.

**Session** (`session.rs`)

| Command | Returns | Notes |
|---|---|---|
| `recent_list(limit?)` | `RecentFile[]` | newest first; `exists` checked at read time |
| `recent_add(path, fileType?, width?, height?)` | `()` | upsert, then `menu::set_recents` and global `recents-changed` |
| `recent_clear()` | `()` | same notifications |
| `pref_get(key)` | JSON or `null` | |
| `pref_set(key, value)` | `()` | |
| `recovery_begin()` | `string` | `<pid>-<window label>-<unix ms>` |
| `recovery_save(sessionId, items)` | `()` | Empty `items` deletes the session. For items with `imageDocId`, the PNG comes from `ImageStore::full_image`. |
| `recovery_list()` | `RecoverySession[]` | orphaned and released sessions only |
| `recovery_restore(sessionId)` | `RecoveredItem[]` | PNGs re-open as derived documents (`ImageStore::insert_derived`). `sourceChanged` compares the source's size and mtime with the snapshot. The session stays on disk until `recovery_discard`. |
| `recovery_discard(sessionId)` | `()` | deletes the directory and the row |
| `recovery_release(sessionId)` | `RecoverySession \| null` | drops the owner lock and keeps the files: the session is then listed and restored like an orphaned one. A later `recovery_save` takes it back. |

`session::setup` opens the database. If that fails, log it and keep running: commands then return `unavailable`, except reads, which return empty results. Helpers for other modules: `pref_value`, `set_pref_value`, `discard_own_recovery` (deletes the sessions this process still owns; released ones stay).

**Files and windows** (`files.rs`, `windows.rs`)

| Command | Returns | Notes |
|---|---|---|
| `list_paths(paths, sort?)` | `FolderListing` | Explicit files in the given order (sorted when `sort` is given). `folder` = common parent or `""`; `selectedIndex` = 0; unsupported or missing paths dropped; none left → `invalid`. Thumbnails work as for folders. |
| `file_stat(path)` | `FileStat` | implemented |
| `watch_paths(paths)` | `()` | Replaces the calling window's watched set (files and folders, non-recursive). Changes → `fs-change { path, kind: "modified"\|"removed"\|"created" }` to that window, debounced 300 ms per path. For folders, `path` is the folder. |
| `take_initial_paths()` | `string[]` | Per calling window. `main` gets the command-line paths; new windows get the paths given to `new_window`. |
| `ui_ready()` | `string[]` | Called by the UI once its `open-paths` listener is registered. Until then, `open-paths` for that window are queued (second launch, macOS `Opened`); this returns and clears the queue. |
| `new_window(paths)` | `string` (label) | Label `w<N>`, same size and min size as `main`. Overlay title bar and hidden title on macOS; drag-drop enabled. |
| `set_window_dirty(count)` | `()` | Unsaved item count of the calling window; cleared when the window is destroyed |
| `confirm_quit()` | `()` | `session::discard_own_recovery`, then exit |

Run events (`windows::on_run_event`):
- macOS `RunEvent::Opened { urls }` (file associations, Dock drop): `file://` URLs become paths. Before any window has called `take_initial_paths`, queue them for `main`; afterwards emit `open-paths { paths }` to the focused window (or the last focused).
- Second launch (`tauri-plugin-single-instance`, all desktop OSes): argv paths (via `initial_paths_from_args`) → `open-paths` to the focused window, which is unminimized and focused. No paths → just focus.
- `RunEvent::ExitRequested`: if the sum of dirty counts > 0 and quit was not confirmed, `api.prevent_exit()` and emit `quit-requested { unsaved }` to the focused window.
- Edit progress (`edit-progress`) is emitted to the calling window, not to `main` (edit Rust agent changes `edit_image` accordingly).

**File associations** (`tauri.conf.json` `bundle.fileAssociations`): jpg/jpeg, png, webp, gif, bmp, tif/tiff, svg. Role `Viewer` for gif and svg, `Editor` for the rest, with correct MIME types and human-readable names.

**Export** (`commands.rs`): `export_flattened(docId, annotations, outPath, crop?, options?)`. `options: { format: "png"|"jpeg"|"webp"|"tiff"|"bmp", quality?: 1..100, lossless?: bool }`. Absent = from the extension, quality 90. The extension must belong to the format, else `invalid`. Writes stay atomic (temp + rename).

### Native menu (macOS only)

Built in `menu::setup`. Windows and Linux draw the same menus in the app's own title bar (`app/src/platform/windowsMenu.ts`). Custom items emit `menu-command { id }` to the focused window. **Ids are command registry ids** (`app/src/ui/commands.ts`). Accelerators in parentheses.

- **App:** About (predefined), Settings… `app.settings` (⌘,), Services, Hide, Hide Others, Show All, Quit (predefined; goes through `ExitRequested`).
- **File:**
  - New Window `file.newWindow` (⌘N); Open… `file.open` (⌘O); Open Folder… `file.openFolder` (⇧⌘O).
  - Open Recent ▸ items `recent.<path>` plus "Clear Menu" `file.clearRecents` (rebuilt by `set_recents`).
  - New from Clipboard `file.newFromClipboard`.
  - Close Window `file.closeWindow` (⌘W); Save `file.save` (⌘S); Save As… `file.saveAs` (⇧⌘S); Export… `file.export` (⇧⌘E).
- **Edit:**
  - Undo `edit.undo` (⌘Z), Redo `edit.redo` (⇧⌘Z). Custom items: the UI decides between text-field undo and annotation undo.
  - Cut, Copy, Paste, Select All: predefined, so text fields behave natively.
  - Duplicate `arrange.duplicate` (⌘D); Clear Annotations `edit.clear`.
- **View:** Zoom In `view.zoomIn` (⌘=), Zoom Out `view.zoomOut` (⌘-), Actual Size `view.actual` (⌘1), Zoom to Fit `view.fit` (⌘0), Filmstrip `panel.filmstrip`, Stickers `panel.stickers`, Enter Full Screen (predefined).
- **Image:** one item per image command, `image.<ImageCommand>`. Rotate Left (⌘L) and Rotate Right (⌘R) carry accelerators; the rest have none.
- **Capture:** Region… `capture.region`, Window… `capture.window`, Screen `capture.screen`. No accelerators: the global shortcuts are separate and configurable.
- **Window:** Minimize, Zoom (predefined).
- **Help:** Keyboard Shortcuts `help.shortcuts` (⌘/).

Key equivalents reach the web page first. WebKit only gives a key to the menu when the page did not call `preventDefault`. So JS handlers and menu accelerators never both fire, as long as JS handlers call `preventDefault` whenever they act.

---

## UI

### Backend and test hooks

`app/src/lib/backend.ts` declares every new method; the Tauri side is wired and the browser mock is complete. In the mock, `window.__scMock.emit(event, payload)` drives host events for tests and the demo:
- `menu-command` (id), `open-paths` (string[]), `capture-shortcut` (mode), `fs-change` (FsChange), `quit-requested` (n), `close-requested` (null);
- mock-only outcomes: `mock-closed`, `mock-quit`.

Mock state lives in `localStorage` under `sc.mock.*`:
- `permission`: `"denied"` simulates a missing permission;
- `clipboardEmpty`: `true` makes paste find nothing;
- `mtimes`: per-path mtimes.

### Command ids

New registry entries (platform UI agent, `commands.ts`; the host members exist in `CommandHost`):

| Id | Title | Shortcut |
|---|---|---|
| `file.save` | Save | ⌘S |
| `file.saveAs` | Save As… | ⇧⌘S |
| `file.export` | Export… | ⇧⌘E |
| `file.newWindow` | New window | ⌘N |
| `file.closeWindow` | Close window | ⌘W |
| `file.newFromClipboard` | New from clipboard | (⌘V outside text fields with no selection) |
| `file.clearRecents` | Clear recent files | |
| `capture.region` / `capture.window` / `capture.screen` | Capture region… / window… / screen | configured global shortcut shown as a hint |
| `app.settings` | Settings… | ⌘, |

`file.saveAs` opens the Save As sheet, `file.export` the Export sheet (share tiles). Image commands keep `image.<id>`, including the new `rotateAngle`, `resize` and `adjust`.

**Menu routing** (`usePlatform`):
- `menu-command` ids run the registry command with that id, if it is enabled; a disabled command shows its reason as an info toast.
- `edit.undo` / `edit.redo`: if a text field or contentEditable has focus, `document.execCommand('undo' | 'redo')`; otherwise `host.undo()` / `host.redo()`.
- `recent.<path>` opens the path.

**DOM clipboard events** (`usePlatform`, document level). These cover Edit ▸ Copy / Paste chosen with the mouse, and the browser mock:
- `copy` with no focused text field and no text selection: `preventDefault()`, then `host.copyImage()`.
- `paste` outside text fields: `preventDefault()`, then `paste()`.

**Keyboard** (App, bubble phase; existing gates apply):
- ⌘S save; ⇧⌘S save as; ⌘V paste (outside text fields).
- ⌘, settings; ⌘N new window; ⌘W close window (non-macOS only, since macOS has the menu).

### Capture UX (platform UI)

- **Entry points:** top bar Capture button (primary click = region; menu with Region / Window / Screen and the configured shortcuts), empty state (three buttons), ⌘K, the macOS menu, and global shortcuts (`onCaptureShortcut`).
- **Flow:** check `capturePermission()`.
  - `denied` → permission sheet: one paragraph on why macOS needs Screen Recording, a numbered list of the steps, buttons Open System Settings (`openCaptureSettings`), Try Again, Cancel. The first time it shows, also call `requestCapturePermission()` so the app appears in the list.
  - Otherwise → `captureScreen(mode, hideWindow)` with the pref `capture.hideWindow` (default true).
- **While capturing:** a small "Capturing…" status with Cancel (`cancelCapture`). On a Windows window capture, it says "Use the Snipping overlay to pick a window or region".
- **Result:** `host.showDocument(summary, 'capture')` and a toast "Screenshot captured". `null` → nothing (no toast). Errors → error toast.
- **Paste:** `pasteImage()` → `showDocument(summary, 'clipboard')`; `null` → info toast "The clipboard has no image".

### Settings sheet (platform UI)

A modal sheet (⌘,, top bar ⋯ menu, ⌘K). Sections:
- **Capture:**
  - one shortcut recorder per mode: click, press a combination, Esc cancels, ⌫ clears. Accelerator strings use `CommandOrControl` on both OSes.
  - "Hide this window while capturing" (`capture.hideWindow`).
  - "Play a sound when a screenshot is taken" (`capture.sound`, default true; desktop only). The app plays it (`shutter.rs`) once the picture is taken; not for a bug report's picture of the window.
  - Platform notes from capabilities. Registration errors appear next to the field.
- **Export:** default format (`export.format`: png | jpeg | webp | tiff | bmp), quality slider 1–100 (`export.quality`, default 90), "WebP lossless" (`export.webpLossless`).
- **Mouse wheel:** auto / zoom / pan (moved here from ⌘K-only; the existing localStorage key stays).

Preferences live in the DB through `prefGet` / `prefSet` (keys above). UI-only conveniences may stay in `localStorage`.

### Save semantics (session UI)

- **Save (⌘S):**
  - If this item has a save target from an earlier Save / Save As in this window: `fileStat(target)`. If size or mtime differ from what we last wrote, confirm "“name” was changed by another application. Replace it?" (Replace / Save As… / Cancel). Then export there with the same options.
  - Else, a picture opened from a PNG, JPEG, WebP, TIFF or BMP file: write over that file, no sheet, no dialog.
  - Else, any other picture (capture, paste, new picture, HEIC…), when Settings ▸ General has a **Save folder** (issue
    #326, pref `save.folder`): written in that folder with no sheet and no dialog, in the format the sheet would
    pre-select and under the name the dialog would propose. An existing file is never replaced: the name becomes
    `stem (2).ext`, `stem (3).ext`… (`save_folder_target`). A folder that is gone or cannot be written to: a
    notification says so and the save goes on as without a folder.
  - Else: straight to `pickSavePath` (no export sheet), in the format the sheet would pre-select. New pictures are
    named `SkitchCraft-<date> at <time>`.
  - Else (PDF page, animation): Save As.
- **Save As… (⇧⌘S):**
  1. The Save As sheet: format, quality (jpeg, lossy webp), WebP lossless, output size (crop applied).
  2. A note when annotations exist: "Annotations are flattened into the exported image" (PRD §9.4).
  3. Then `pickSavePath(stem-annotated.<ext>, format)`.
     The dialog opens in the Save folder when one is set and still exists, else beside the picture's file.
  - If the chosen path equals the item's **source file**, confirm "Replace the original image? The original pixels cannot be recovered." (PRD §9.5). The OS dialog's own replace prompt does not count as this confirmation.
- **Export… (⇧⌘E, the Share button, a click on the drag tab):** the Export sheet. Share tiles come first, the format is a
  menu in the title bar, and Save… does the same as Save As.
- In simple mode both sheets pre-select the recommended format and hide the picture options; Save As shows PNG, JPEG and
  the documents, and "More formats…" shows everything.
- **Quick share buttons (issue #327):** each share that really happened is counted per destination, on this device only
  (`localStorage` `sc.shareUsage`, never sent anywhere). The 1 to 3 most used destinations show as one-click buttons
  next to Share (most used first; equal counts: the most recent first), and the used ones come first in the Export
  sheet. A quick button sends without the sheet, with the options the sheet opens with; a social site skips its
  explanation. Share link is never a quick button (it has its own). No button before a first use. A
  destination that is not offered here is left out; one that cannot take the picture shown, or any of them with no
  picture open, is disabled. In a narrow window the quick buttons go first, the least used one first. Settings,
  "Export defaults": "Put my most used share destinations first" (off: no buttons, no counting; the counts are kept).
- **After a successful export:** the item's save target = that path, with `{size, mtime}` from `fileStat`. The item becomes clean. Add the target to recents.
- Copy (⌘C) does not change saved state.

### Dirty tracking, prompts and quit (session UI)

- An item (navigation key) is **dirty** when its History `list`, `crop` or `image` differs by reference or value from its baseline. The baseline is set when the item is opened, restored or saved. Undoing back to the baseline makes it clean again.
- The window's dirty count covers the current annotator plus the per-path store. Report it with `setWindowDirty(count)` on every change.
- The top bar shows a dot (`dirty`) for the current item.
- **Close image** (✕, `file.close`): no question. ⌘Z reopens the image. Its unsaved changes are written and released (`recoveryRelease`), and stay listed with the recent files until they are restored or discarded.
- **Close window** (`onCloseRequested`, `file.closeWindow`): if anything is dirty, show a dialog.
  - One item: "Save changes to “name”?" with Save… (Save flow, then continue) / Don't Save / Cancel.
  - Several items: "N images have unsaved changes" with Discard Changes / Cancel.
  - Continuing discards the recovery session (`recoveryDiscard`).
- **Quit:** on `quit-requested(n)`, the focused window asks "Quit and discard unsaved changes in N images?" with Quit / Cancel. Quit → `confirmQuit()`.

### Recovery (session UI)

- **Autosave:** on the first dirty change, `recoveryBegin()` once per window. Then `recoverySave(id, items)` 1.5 s after the last change, and when the window loses focus. Items = every dirty key:
  - `imageDocId` = the current image's docId if the item shows an edited, captured or pasted image, else null;
  - `sourceModifiedMs` / `sourceSize` from `fileStat(sourcePath)` (cached per open).
  - No dirty items left → `recoverySave(id, [])`.
- **Restore:** at startup, only in the window that received no initial paths and only once per app run, call `recoveryList()`. If any sessions exist, show "Recover unsaved work" listing each item (name, annotation count, "edited", "file changed" or "file missing" badges). Buttons: Restore All, Discard, Later.
  - Restore: `recoveryRestore(id)` → build Histories `{...EMPTY_HISTORY, list, crop, image}` keyed by `key`, open the first item, set the filmstrip to a `listPaths` of the restored source paths when there is more than one, then `recoveryDiscard(oldId)`.
  - The restored items are dirty (baseline = empty), so a new session snapshots them again within 1.5 s.
- **Documents without a file** (capture, paste) use the key `capture:<n>` or `clipboard:<n>`, with `sourcePath` null and `imageDocId` = their own docId.

### External changes (session UI)

- `watchPaths([current source path, current listing folder])` whenever they change.
- `fs-change` for the current source:
  - `modified` → toast "“name” changed on disk" with Reload. Reload = `openImage(path)` again (the cache key includes mtime) and show it. Annotations are kept.
  - `removed` → toast "“name” was moved or deleted. Your changes are kept until you close it."
- `fs-change` for the listing folder (debounced 500 ms) → re-list the folder and keep the current index by path.

### Windows, open-with and multiple selection (platform UI + App)

- **New window:** `file.newWindow` / ⌘N → `newWindow([])`. "Open in New Window" in the filmstrip context → `newWindow([path])`.
- `onOpenPaths(paths)`:
  - 1 path → App `openPath`.
  - Several files → `listPaths(paths)` → filmstrip on that listing, open the first.
- **Open… (⌘O)** uses `pickFiles()`; more than one file behaves like several `open-paths`.
- **Window title** = current file name (`setWindowTitle`); "SkitchCraft" with no document.

### Annotate (annotate UI)

- **Filled shapes:** `ToolStyle.shapeFill`. The shape popover gets a Fill toggle (outline / filled) for rect, round rect and ellipse.
  - New shapes: `fill = color` (opaque), stroke unchanged.
  - With a selection, toggling fill applies to the selected rect and ellipse annotations (one undo step).
  - Recoloring a filled shape recolors its fill too. Highlight boxes are unaffected.
- **Crop ratios:** `cropRatio` / `setCropRatio` (toolState). The crop tool's palette popover lists `CROP_RATIOS` plus a portrait toggle (disabled for free and 1:1).
  - `original` = the document's aspect ratio. Drawing and corner-resizing keep the ratio, anchored at the opposite corner and clamped to the image; edge handles keep the ratio by resizing the other side symmetrically.
  - Changing the ratio refits an open draft to the largest rect of that ratio, centered in the draft.
  - Enter applies, as today.
- **Undo memory limit (PRD §6.2):** at most 100 undo steps; older steps are dropped (with their crop and image entries). Derived documents referenced only by dropped steps are then closed by App's existing sweep.

### Edit (edit UI)

New image commands in `IMAGE_COMMANDS`: `rotateAngle` "Rotate by angle…" (keywords straighten, level, tilt, horizon), `resize` "Resize…", `adjust` "Adjust colors…" (brightness, contrast, saturation, exposure, temperature).

- **Rotate by angle:** mode bar with a slider −45…45° (0.1° steps, numeric field, ⌥-drag fine), Crop / Expand toggle, Reset, Apply.
  - Preview: `preview.rotation` = angle (ImageCanvas rotates the view like the rotation gesture), plus a rule-of-thirds grid overlay that stays axis-aligned. With Crop, also a dimmed outline of the crop rectangle.
  - Apply → `rotateAngle`.
- **Resize:** a sheet with width and height in px, percent, and a lock aspect ratio toggle (default on), presets 25 / 50 / 200 %, and the resulting megapixels.
  - Errors are shown inline: out of range, or over `maxPixels` from capabilities.
  - Apply → `resize`.
- **Adjust:** mode bar or side card with five sliders (−100…100, double-click resets one), Reset All, Apply.
  - Live preview: `preview.adjust` → ImageCanvas → tile shader uniforms with the same formulas.
  - Apply → `adjust`.
- **Annotation mapping** through the new ops (`transform.ts`):
  - `rotateAngle`:
    - points map affinely;
    - rect, ellipse, highlight, text, marker, stamp and emoji re-center and add the angle to `rotation`;
    - arrows and pens map their points;
    - redactions take the axis-aligned bounding box of their mapped corners, so they still cover the same pixels.
  - `resize` scales positions; sizes (stroke width, text size, marker radius, emoji size) scale by √(sx·sy).
  - `adjust` keeps annotations unchanged.
- **Renderer** (`renderer.ts`): add the adjustment uniforms to the fragment shader, applied to straight-alpha color before the checkerboard composite. Identity when null.

### Workspace chrome

- **TopBar** (platform UI): Capture button, a Save state dot (`dirty`) next to the document name, and Settings and New Window in the overflow menu. Existing props stay.
- **EmptyState:** Capture region / window / screen buttons (when `captureModes` is non-empty), and Paste from clipboard.
- **StatusBar** (session UI): the format dropdown becomes "Export…" with the default format from prefs.
- **ShortcutsSheet:** add ⌘S, ⇧⌘S, ⌘V, ⌘N, ⌘, and the capture shortcuts.
- **Recents** come from `recentList()`. On first run, any `localStorage` recents (`skitch.recentFiles`) are migrated with `recentAdd`, then the key is removed.

---

## Adjustments (normative)

The Rust op and the GPU preview implement exactly this. Inputs E, T, B, C, S are each in −100..100. Per pixel, with straight alpha and channels in [0, 1] (8-bit / 255):

1. **Exposure and temperature (linear light).**
   - l = srgbToLinear(c), the IEC 61966-2-1 piecewise curve.
   - l = l · 2^(E/50), i.e. ±2 EV.
   - l.r = l.r · (1 + 0.2·T/100); l.b = l.b · (1 − 0.2·T/100). Warm is T > 0.
   - c = linearToSrgb(clamp(l, 0, 1)).
2. **Brightness (midtone gamma):** c = c^(2^(−B/100)). B = 100 gives γ 0.5 (brighter); black and white are fixed.
3. **Contrast (pivot ½):** c = clamp((c − ½) · 2^(C/50) + ½, 0, 1), i.e. ×4 … ×¼.
4. **Saturation:** y = 0.2126·r + 0.7152·g + 0.0722·b; c = clamp(y + (c − y) · (1 + S/100), 0, 1). S = −100 gives gray.

Output is round(c · 255); alpha is unchanged. All five zero gives the exact input.

## Testing expectations

- **Rust:** unit tests per crate. sc-db tests use temp dirs and `open_in_memory`. sc-capture tests stay portable. `sc-app` keeps compiling on Windows: put platform code behind `#[cfg]`, and cross-check with `cargo clippy --target x86_64-pc-windows-msvc` on your crate when it has Windows code.
- **UI:** Vitest for pure logic (dirty tracking, ratio math, mapping, command ids, shortcut recorder parsing, dims). Every new user flow must work in the browser mock (`make dev-ui`, `?demo=1`) so the integrator's end-to-end run can drive it through `window.__scMock`.
