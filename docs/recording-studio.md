# Recording studio (microphone, camera bubble, live drawing)

Extends `video-capture.md`. A screen recording can now take the **microphone**, show the user's **camera** in a
circle on screen, and let the user **draw live** on the recorded area with the usual annotation tools. Everything
that should appear in the video is a real window on screen (camera bubble, drawings), so the recorder captures it
as it happens: strokes appear in the video while they are drawn. The control bar stays out of the video
(`content_protected`, as today). Goal: an extra simple mini recording studio.

## Options (before recording)

In advanced mode, on the start screen under Open / New / Paste, two switches: **Camera** and **Microphone**
(`role="switch"`); the stored choices apply to every recording, shown or not. Capture
and record are in the top bar's Capture menu only (Region, Window, Screen, then Record region, Record a window, Record
screen). Per-viewer preferences `skitch.recordAudio` and `skitch.recordCamera` (`ui/storage.ts`), both default off.
The Microphone switch is shown only when `Capabilities.videoAudio` is true. Turning the Camera on turns the Microphone
on too (it can be turned off again). Turning either on asks the system for access at once (`askMediaAccess` in
`record/studio.ts`: `getUserMedia`, streams closed at once), so a later recording never stops on a prompt; a refusal
shows a red "!" on the switch with a tooltip.

**Record a window**: offered where the windows can be listed (`sc_capture::window_list`: macOS through
`CGWindowListCopyWindowInfo`, Windows `EnumWindows`, Linux X11 `xprop` + `xwininfo`; not Wayland). The region overlays
then show the window under the pointer (`record_windows` gives the windows in the overlay's CSS pixels, the app's own
left out); a click records that window's rectangle (it does not follow the window if it moves).

`Backend.recordScreen(mode, hideWindow, options: RecordOptions)` with
`interface RecordOptions { audio: boolean; camera: boolean }`; Tauri command `record_screen` gets `options`
(camelCase JSON: `{ audio, camera }`, optional: missing = both off). The Record region / Record screen commands (palette, menu) use the same
stored preferences.

## Recorder audio (`crates/sc-capture/src/record.rs`)

`start(area, audio: bool, cancel)`; resume after a pause keeps the same `audio` flag.

| Platform | Audio |
| --- | --- |
| macOS | `screencapture -v -x -g -R x,y,w,h out.mov` (`-g` = default input; the rectangle is the whole screen, see video-capture.md) |
| Linux X11 | ffmpeg adds `-f pulse -i default` (works on PipeWire too), `-map 0:v:0 -map 1:a:0`, `-c:a aac -b:a 160k` |
| Windows | ffmpeg adds `-f dshow -i audio=<first audio device>` (from `ffmpeg -list_devices true -f dshow -i dummy`, cached), same maps and `-c:a aac -b:a 160k` |
| Wayland | `wf-recorder -a` |

`Capabilities.video_audio: bool` (`videoAudio` in TS): true on macOS, on Linux when the ffmpeg build lists the
`pulse` input (or wf-recorder on Wayland), on Windows when a dshow audio device is found. Joining paused segments
keeps the audio: `sc_engine::concat_videos` on macOS (`video_mac::concat`) inserts every audio track of each part
into the composition (today it inserts only video); ffmpeg concat with `-c copy` already keeps it.

macOS: `app/src-tauri/Info.plist` gets `NSCameraUsageDescription` and `NSMicrophoneUsageDescription` (Tauri merges
it into the bundle and embeds it in dev builds). wry grants `getUserMedia` to the page by default once macOS allows
the app.

## Studio windows

All are helper windows (`rec-*`, capability `capabilities/recording.json`), transparent, no decorations, no
shadow, always on top, skip taskbar, opened by Rust after the area is known and the recorder started, closed with
the bar. Geometry below is in **logical points, global desktop space** (macOS points; elsewhere physical / scale).

- **`rec-draw`**: covers the recorded area exactly (region rect, or the recorded screen). Not content-protected.
  Created with `set_ignore_cursor_events(true)` and not focused: clicks go to the apps below until drawing is on.
- **`rec-camera`**: only when the camera option is on (or turned on from the bar). Not content-protected. Initial
  bubble: diameter 180 pt (plus the border, see below; window side = 180 + 2 × 16 pt slack so the border fits), in
  the bottom-left corner of the recorded area with a 24 pt margin. Created after `rec-draw`, so it is above it. Non-focusable (no keyboard): fullscreen is left with a double-click or the bar's button.
- **`rec-bar`**: as today (content-protected), but it grows: see "Bar". The bar is the **source of truth** for the
  studio state (draw on/off, tool, style, camera on/off) and tells the other windows through events.

Rust commands (all in `app/src-tauri/src/record.rs`, registered in `lib.rs`):

- `studio_info() -> Option<StudioInfo>`: `{ area: {x,y,w,h}, scale, audio, camera }` while a recording runs
  (area in logical points, global), None otherwise. Every studio window reads it on start.
- `studio_camera(show: bool)`: opens (at the initial bubble place) or destroys `rec-camera`; updates
  `StudioInfo.camera`.
- `studio_draw(on: bool)`: `rec-draw` stops / starts ignoring the cursor; on = also focus it (keyboard for the text
  tool, Esc, ⌘Z). Off = ignore the cursor again and make the overlay non-focusable (`set_focusable(false)`), so it
  never keeps or takes the keyboard from the apps below (the overlay is built non-focusable: no focus steal on open).
- `studio_camera_full(full: bool)`: the bubble filled the area (or came back); the camera then goes under the
  drawings, so strokes stay visible over a fullscreen camera.

Stacking (all windows share the always-on-top level): bottom to top `rec-draw`, `rec-camera`, `rec-bar`; with a
fullscreen camera `rec-camera`, `rec-draw`, `rec-bar`. Rust re-applies it (`order_studio`: `orderFrontRegardless`
on macOS, topmost again elsewhere) after opening the studio, after `studio_draw(true)` (focusing the overlay brings
it to the front) and after the camera changes.

Windows move / resize themselves from JS with `@tauri-apps/api/window` (`getCurrentWindow().setPosition(new
LogicalPosition(...))`, `setSize(new LogicalSize(...))`, `startDragging()`), so `recording.json` adds
`core:window:allow-set-position`, `core:window:allow-set-size`, `core:window:allow-set-focus`,
`core:window:allow-set-ignore-cursor-events` and `core:window:allow-start-dragging` (already there).

## Events (webview to webview, `emitTo(label, name, payload)` from `@tauri-apps/api/event`)

| Event | From → to | Payload |
| --- | --- | --- |
| `studio-style` | bar → `rec-draw`, `rec-camera` | `{ tool: LiveTool, style: ToolStyle }` (also sent once each window says hello) |
| `studio-draw` | bar → `rec-draw` | `{ on: boolean }` |
| `studio-cmd` | bar → `rec-draw` | `{ cmd: 'undo' \| 'redo' \| 'clear' }`; `rec-camera` gets `{ cmd: 'fullscreen' \| 'size', size?: 'S' \| 'M' \| 'L' }` |
| `studio-hello` | `rec-draw` / `rec-camera` → bar | `{ label }`: the bar answers with `studio-style` (and `studio-draw` for the overlay). Sent every 300 ms until the first `studio-style` arrives (10 s at most), since the bar's listener may register later; the bar also pushes style and draw state to both windows once its listeners are ready, and re-sends `studio-style` with every `studio-draw { on: true }` |
| `studio-draw-off` | `rec-draw` → bar | `{}`: Esc in the overlay turned drawing off |
| `studio-camera-state` | `rec-camera` → bar | `{ fullscreen: boolean }` |
| `studio-camera-pick` | `rec-camera` → bar | `{}`: a click on the bubble selects / unselects it |

`LiveTool = 'select' | 'arrow' | 'text' | 'shape' | 'pen' | 'marker'` (no redact, no crop: they need the picture's
pixels). The starting style is the main window's last tool style: the main window stores its `ToolStyle` in
`skitch.toolStyle` whenever it changes; the bar reads it (falls back to `DEFAULT_STYLE`) and writes its own changes
back to the same key. Starting tool: `pen`.

## Bar (`app/src/record/RecordBar.tsx`)

A recording **starts paused**: the recorder is ready (area picked, studio open) but records nothing until the user
presses **Record** (or Space). While paused, the drawing overlay shows the recorded area as a dashed frame (gone as soon
as the recorder resumes). Stop before anything was recorded saves nothing.

Row 1 (always, nothing in it moves or changes width): ● time · **Record / Resume / Pause** (one width: the labels are
stacked in one grid cell) · **Microphone** toggle (when the recorder can take it; `studio_audio`: the next segment
records it, a running segment restarts) · **Camera** toggle (turning it on turns the microphone on too) ·
**Fullscreen** (never greyed out: with the camera off it turns the camera on, full) · ✕ **Cancel**
(discards) · **Stop**. Nothing is greyed out while pausing or resuming. The bar window accepts the first click (no
click is lost to activating the app).

Row 2 (always there; there is no Draw button: picking a tool draws with it, picking the tool in use again stops
drawing so the apps under the overlay take the clicks): tool buttons Arrow, Rectangle (shape roundRect), Ellipse, Line (shape line), Pen,
Highlighter (pen highlighter), Text, Step marker · 7 colour swatches (Pink, Red, Orange, Yellow, Green, Blue,
White from `PALETTE`) · size button cycling S M L XL XXL (glyph from `ui/sizeGlyphs`) · Undo ·
Clear. Reuse the icons of `ui/icons.tsx` / `ui/toolGlyphs.ts`; no popovers (the bar window is small).

The bar resizes its own window (`setSize(LogicalSize)`) to fit its rows; its top-left corner stays put, except that it moves up when the new height would run past the bottom of its monitor (never while the user drags it). Width ~ the
widest row, height 44 pt per row. Shortcut keys while the bar has focus: the tool keys of `TOOL_KEYS`, D = Draw,
⌘Z / ⇧⌘Z, Space = Record / Pause. While drawing, the overlay has the keyboard: it sends the tool keys and D to the bar
(`studio-key` event), so the same shortcuts work there.

## Camera bubble (`app/src/record/CameraBubble.tsx`, window `rec-camera`)

- `getUserMedia({ video: { width: 1280, height: 720 }, audio: false })`, `<video autoplay muted playsinline>`,
  mirrored (`scaleX(-1)`), `object-fit: cover`, in a circle. Border: `style.color`, width
  `3 × SIZE_FACTORS[style.size]` px, round. Soft shadow inside the window slack.
- Drag inside the disc = move (the window follows the pointer in screen coordinates); it snaps (`snapBubble`, 14 pt)
  to the sides of the recorded area (24 pt in) and to its vertical and horizontal centre lines. Drag the disc's edge
  (`onRing`, 10 pt band, resize cursor) = resize around its centre. Wheel / trackpad pinch (WebKit `gesturechange`,
  or wheel with ctrlKey) = scale too; diameter 96 to 640 pt. Double-click = fullscreen toggle.
- The border keeps the look it appeared with: the bar sends `studio-style` to the bubble only when it says hello
  (shown or shown again) and while it is selected. A click on the bubble (no drag) sends `studio-camera-pick`: the bar
  toggles the selection (dashed outline on its Camera button); the colours and the size then change the border.
  Picking a tool or turning drawing on (D) unselects it. Nothing shows on the bubble itself (it would be in the video).
- Fullscreen: the window takes the recorded area (`studio_info().area`), the video fills it as a rectangle (cover,
  no border, no radius); double-click / the bar's Fullscreen button restore the previous bubble place and size.
- No visible controls on the bubble (they would be in the video).
- Camera refused or missing: the bubble shows a small "Camera unavailable" disc (still movable) and the bar's Camera
  toggle can close it.
- Stops the camera tracks on unload.

## Live drawing (`app/src/record/LiveDraw.tsx`, window `rec-draw`)

- `useAnnotator(doc)` with a synthetic `ImageSummary` the size of the window (CSS px, `docId: -1`, one level, no
  tiles). View `{ scale: 1, cx: w / 2, cy: h / 2 }`, vp = window size: document px = client px.
- A full-window element takes pointer events and calls `annotator.canvasBindings.onToolDown / Move / Up / Cancel /
  DoubleClick / Hover` with client coords and `{ scale: 1, shift, alt }`; cursor from `canvasBindings.cursor`.
  `<AnnotationLayer>` draws, with `ctx = { doc, interacting: false, fetchTile: () => Promise.reject() }`.
- Transparent background always (no dimming), so the video shows only the strokes.
- `studio-style` → `setTool` / `setStyle`; `studio-cmd` → `undo` / `redo` / `clear` (clear fades the layer out in
  250 ms, then clears); `studio-draw` on/off → `studio_draw` is called by the bar, the overlay only tracks the state.
- Keys while focused: Esc = drawing off (emits `studio-draw-off`; with a text editor open it closes the editor
  first), ⌘Z / ⇧⌘Z, Backspace / Delete deletes the selection (select tool).

## Code map

- Rust: `crates/sc-capture/src/record.rs` (audio flag, capabilities), `crates/sc-capture/src/lib.rs`
  (`Capabilities.video_audio`), `crates/sc-engine/src/video_mac.rs` (concat with audio),
  `app/src-tauri/src/record.rs` (options, studio windows and commands), `app/src-tauri/src/lib.rs`
  (register), `app/src-tauri/capabilities/recording.json`, `app/src-tauri/Info.plist`.
- UI: `app/src/main.tsx` (route `rec-draw`, `rec-camera`), `app/src/record/{RecordBar,CameraBubble,LiveDraw,
  studio}.ts(x)` (`studio.ts`: event names, payload types, `LiveTool`, border width helper), `record.css`,
  `ui/EmptyState.tsx` (toggles), `platform/usePlatform.ts`, `lib/backend.ts`, `lib/types.ts`, `App.tsx`
  (`skitch.toolStyle`).
