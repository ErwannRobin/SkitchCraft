# Recording studio (microphone, computer sound, camera bubble, live drawing)

Extends `video-capture.md`. A screen recording can now take the **microphone** and the **computer's own sound**
(what it plays: videos, calls, apps), show the user's **camera** in a
circle on screen, and let the user **draw live** on the recorded area with the usual annotation tools. Everything
that should appear in the video is a real window on screen (camera bubble, drawings), so the recorder captures it
as it happens: strokes appear in the video while they are drawn. The control bar stays out of the video
(`content_protected`, as today). Goal: an extra simple mini recording studio.

## Options

The start screen has no recording options: they are all in the bar (below), which starts paused so they can be set
before pressing Record. Each choice made in the bar is stored per viewer and is the default of the next recording:
`skitch.recordAudio`, `skitch.recordSystemAudio`, `skitch.recordCamera`, `skitch.recordPointer`
(`saveRecordPref` / `loadRecordOptions` in `record/studio.ts`; the record commands read them). Capture
and record are in the top bar's Capture menu only (Region, Window, Screen, then Record region, Record a window, Record
screen). The camera bubble and the recorder ask the system for camera / microphone access themselves.

**Record a window**: offered where the windows can be listed (`sc_capture::window_list`: macOS through
`CGWindowListCopyWindowInfo`, Windows `EnumWindows`, Linux X11 `xprop` + `xwininfo`; not Wayland). The region overlays
then show the window under the pointer (`record_windows` gives the windows in the overlay's CSS pixels, the app's own
left out); a click records that window's rectangle (it does not follow the window if it moves).

`Backend.recordScreen(mode, hideWindow, options: RecordOptions)` with
`interface RecordOptions { audio: boolean; systemAudio: boolean; camera: boolean }`; Tauri command `record_screen`
gets `options` (camelCase JSON: `{ audio, systemAudio, camera }`, optional: missing = all off). The Record region / Record screen commands (palette, menu) use the same
stored preferences.

## Recorder audio (`crates/sc-capture/src/record.rs`)

`start(area, audio: Audio { mic, system }, paused, cancel)`; resume after a pause keeps the same sound.
`set_audio(Audio)` changes it from the next segment.

| Platform | Audio |
| --- | --- |
| macOS | `screencapture -v -x -g -R x,y,w,h out.mov` (`-g` = default input; the rectangle is the whole screen, see video-capture.md) |
| Linux X11 | ffmpeg adds `-f pulse -i default` (works on PipeWire too), `-map 0:v:0 -map 1:a:0`, `-c:a aac -b:a 160k` |
| Windows | ffmpeg adds `-f dshow -i audio=<first audio device>` (from `ffmpeg -list_devices true -f dshow -i dummy`, cached), same maps and `-c:a aac -b:a 160k` |
| Wayland | `wf-recorder -a` |

### The computer's sound (`Audio::system`)

| Platform | How |
| --- | --- |
| Linux X11 | ffmpeg adds `-f pulse -i @DEFAULT_MONITOR@` (the monitor of the default output); with the microphone too, `-filter_complex [1:a][2:a]amix=inputs=2:duration=longest:normalize=0[a]` makes one track (ffmpeg 4.4+) |
| Wayland | `wf-recorder --audio=@DEFAULT_MONITOR@`; wf-recorder takes one source, so the computer's sound wins over the microphone |
| macOS 13+ | `sound_mac.rs`: a ScreenCaptureKit stream with `capturesAudio` (main display, this app's own sound left out, 2×2 px frames at 1 fps ignored) writes AAC to `sound-<n>.m4a` beside screencapture. When the segment ends it is mixed in: AVAssetReader (video passed through, the microphone and the computer's sound mixed by `AVAssetReaderAudioMixOutput`) → AVAssetWriter (one AAC track) → `part-<n>-sound.mov` |
| Windows | `sound_win.rs`: WASAPI loopback of the default output device (`windows` crate) writes raw samples (`f32le`, …) to `sound-<n>.raw`; silence is added while the device sends nothing (loopback is quiet during silence). Mixed in with ffmpeg (`record::mix_args`): `-c:v copy`, `atrim` / `adelay`, `amix` with the microphone, AAC |

macOS and Windows start the sound capture just before the recorder and stop it with the recorder; the two are lined up
by their **ends** (offset = sound length − video length: the extra start is cut, a late start is delayed), since the
recorder takes a moment to start. When the capture or the mix fails, the segment is kept without the computer's sound
(logged). `Capabilities.video_system_audio` (`videoSystemAudio`): macOS 13+, Windows with ffmpeg, Linux as for the
microphone. ScreenCaptureKit is weak-linked (`app/src-tauri/build.rs`) so the app still starts on older macOS.

The bar's **Sounds** toggle (the computer's own sound; speaker icon, after Microphone) calls `studio_system_audio(on)`: from the next
segment, a running one restarts, like the microphone. `StudioInfo` gains `systemAudio` and `canSystemAudio`.

**Which microphone.** `sc_capture::record::audio_inputs()` lists the microphones (`{ id, name }`): macOS the
AVFoundation audio capture devices (`uniqueID`), Windows the DirectShow audio devices (`ffmpeg -list_devices`, the name
is the id), Linux the PulseAudio sources that are not an output's monitor (`pactl list sources`, C locale).
`Audio::mic_device` (`None`: the default input) picks one: macOS `screencapture -G <uniqueID>` (instead of `-g`) or
ScreenCaptureKit's `microphoneCaptureDeviceID`, Windows `-f dshow -i audio=<name>`, Linux `-f pulse -i <source>` or
`wf-recorder --audio=<source>`. Commands: `studio_audio_inputs()` (async, slow on Windows) and
`studio_audio_input(id | null)` (from the next segment, like the switch; a change while the microphone is off restarts
nothing). `RecordOptions.micDevice` and `StudioInfo.micDevice` carry it; `record_screen` drops a stored id that is no
longer listed (the default input then). Stored per viewer in `skitch.recordMicDevice`.

`Capabilities.video_audio: bool` (`videoAudio` in TS): true on macOS, on Linux when the ffmpeg build lists the
`pulse` input (or wf-recorder on Wayland), on Windows when a dshow audio device is found. Joining paused segments
keeps the audio: `sc_engine::concat_videos` on macOS (`video_mac::concat`) inserts every audio track of each part
into the composition (today it inserts only video); ffmpeg concat with `-c copy` already keeps it.

macOS: `app/src-tauri/Info.plist` gets `NSCameraUsageDescription` and `NSMicrophoneUsageDescription` (Tauri merges
it into the bundle and embeds it in dev builds). wry grants `getUserMedia` to the page by default once macOS allows
the app.

Windows: WebView2 would show its own prompt, on behalf of "tauri.localhost". `page_permission` (`record.rs`) answers it:
the `rec-camera` window gets the camera without a prompt. The Windows camera privacy settings still apply.

## The mouse pointer (`RecordOptions.pointer`)

At the end of the bar's second row, a segmented control **Pointer in the video: Normal | Big | Hidden** (where
`Capabilities.videoHidePointer` is true; `role="radiogroup"`, styled unlike the round sound / camera switches). Icons
only (a small arrow, a big arrow, a struck-through arrow), the names in the tooltips.
`RecordOptions.pointer: 'hidden' | 'normal' | 'big'` (Rust `Pointer`, missing = `normal`) is the starting value;
`studio_pointer(pointer)` changes it during the recording: Big shows at once, and the recorder switches to showing or
leaving out the pointer from the next segment (a running segment restarts, as for the sound;
`Recording::set_pointer`). `StudioInfo` gains `pointer` and `canHidePointer`. `recorder_shows_pointer` decides what
the recorder does: Normal shows it, Hidden leaves it out, Big depends on the platform.

- **Hidden**: the recorder leaves the pointer out (`sc_capture::record::start(area, audio, pointer: false, …)`).
  ffmpeg: `-draw_mouse 0` (x11grab, gdigrab). macOS: `screencapture -v` always draws the pointer (`-C` changes
  nothing in video mode), so the segment is recorded in this process by `crates/sc-capture/src/screen_mac.rs`: a
  ScreenCaptureKit stream of the display under the area, `showsCursor` off, up to 60 fps, the bar (window title
  `record::BAR_TITLE`) excluded, the microphone through `captureMicrophone` (macOS 15+), written by AVAssetWriter
  (H.264, HEVC above 4096 px, AAC) to the same `.mov` segments; the computer's sound, the crop and the joins work as
  with screencapture. The session ends at the stop time, so a still screen at the end keeps its length.
- **Big on macOS**: the system pointer itself is drawn 3× bigger (`crates/sc-capture/src/cursor_mac.rs`: SkyLight's
  private `SLSSetCursorScale` / `CGSSetCursorScale`, looked up with `dlsym`; the scale of Accessibility ▸ Pointer
  size, never below the user's own), so it is exactly under the mouse with no lag, and the recorder (screencapture,
  pointer shown) captures it as drawn. Back to the user's size when Big is left or the recording ends; the user's
  size is kept in `$TMPDIR/skitchcraft-pointer-scale` meanwhile, and `record::restore_pointer_size()` at start puts
  it back after a crash. An overlay can never be exactly under the hardware pointer (it always trails by a frame or
  more), which is why macOS does not use one.
- **Big elsewhere** (Windows, Linux X11): the recorder leaves the pointer out and the drawing overlay `rec-draw`
  (already over the recorded area, clicks go through) draws a white arrow 3× the usual size with its tip on the pointer
  (`BigPointer` in `LiveDraw.tsx`, moved by setting its transform directly, no React render per move). The backend
  (`follow_pointer`) reads `cursor_position` every 8 ms while `rec-draw` is open and sends `studio-pointer` (CSS px of
  that window, `null` outside it or when the pointer is not Big) when it changed. It trails the real pointer slightly.

`Capabilities.video_hide_pointer` (`videoHidePointer`): Windows and Linux X11 with a recorder, macOS 15+. Not
Wayland (wf-recorder has no such option, and the overlay cannot be placed there).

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
| `studio-fade` | bar → `rec-draw` | `{ on: boolean }`: new drawings fade out by themselves (also part of the answer to `studio-hello`) |
| `studio-hello` | `rec-draw` / `rec-camera` → bar | `{ label }`: the bar answers with `studio-style` (and `studio-draw` for the overlay). Sent every 300 ms until the first `studio-style` arrives (10 s at most), since the bar's listener may register later; the bar also pushes style and draw state to both windows once its listeners are ready, and re-sends `studio-style` with every `studio-draw { on: true }` |
| `studio-draw-off` | `rec-draw` → bar | `{}`: Esc in the overlay turned drawing off |
| `studio-camera-state` | `rec-camera` → bar | `{ fullscreen: boolean }` |
| `studio-camera-pick` | `rec-camera` → bar | `{}`: a click on the bubble selects / unselects it |
| `studio-camera-selected` | bar → `rec-camera` | `{ on }`: the bubble is selected (its anchors resize it) |
| `studio-camera-box` | `rec-camera` → `rec-ui` | `{ box }`: the bubble's window while selected, else `null` |
| `studio-chrome` | `rec-draw` → `rec-ui` | the selected drawings, snap guides and marquee to show out of the video |
| `studio-selection` | `rec-draw` → bar | the first selected drawing with a size and its size step, or `null` |
| `studio-camera-device` | bar → `rec-camera` | `{ id: string \| null }`: open this camera (a media device id; null: the default one) |

`LiveTool = 'select' | 'arrow' | 'text' | 'shape' | 'pen' | 'marker' | 'redact' | 'stamp'` (no crop: it needs the
picture). **Redact** blurs what is under it, live, a little, so it can still be made out: the page does not see the
other apps' pixels, so the overlay sends the boxes of its redactions (the one being drawn too) to `studio_blur(boxes)`,
and macOS puts system blur views (`NSVisualEffectView`, blending behind the window, material `FullScreenUI`) under the
page, one per box; the recorder captures them like any window. The annotation is a `method: 'solid'` redaction
(chosen by `useAnnotator` for the `live` document) whose black box is hidden while the blur works
(`data-blur` on `.live-draw`). Where `studio_blur` answers false (Windows, Linux), the black box stays. `stamp` is the **emoji** tool: `studio-style` carries
`emoji` (an emoji id from `assets/emoji/unicode.json`) and the overlay arms the stamp tool with it (`armStamp`); each click places it. The starting style is the main window's last tool style: the main window stores its `ToolStyle` in
`skitch.toolStyle` whenever it changes; the bar reads it (falls back to `DEFAULT_STYLE`) and writes its own changes
back to the same key. Starting tool: `pen`.

## Bar (`app/src/record/RecordBar.tsx`)

A recording **starts paused**: the recorder is ready (area picked, studio open) but records nothing until the user
presses **Record** (or Space). While paused, the drawing overlay shows the recorded area as a dashed frame (gone as soon
as the recorder resumes). Stop before anything was recorded saves nothing.

Row 1 (always, nothing in it moves or changes width): **Cancel**, a round ✕ at the top left (discards) · **Microphone** toggle (when the recorder can take it; `studio_audio`: the next segment
records it, a running segment restarts) · **Sounds** toggle (when it can be recorded; `studio_system_audio`, likewise) · **Camera**
toggle (turning it on turns the microphone on too) · **Fullscreen** (never grayed out: with the camera off it turns the
camera on, full) · then, at the right end of the bar, ● time · **Record / Resume / Pause** (one width: the labels are stacked in one grid cell) ·
**Stop**. Microphone and Camera each carry a small arrow at their right (one pill, `.rec-split`) that opens a native
menu (`sourceMenu.ts`, Tauri `Menu.popup`: the bar's window is only as big as its rows) of their sources, the default
one first, the current one checked; picking one also turns the source on. Cameras: the bubble uses
`getUserMedia({ deviceId: { exact } })` (falling back to the default camera when that one is gone), stores the cameras
it sees in `skitch.cameraDevices` (only a page that uses the camera can read their names; WebKit gives a page that never
used it no ids at all) and the bar names its own list from it (`cameraChoices`). macOS Desk View (cut from an
iPhone's ultra wide camera, never a camera to film oneself) is left out, told apart by its name. The choice is kept in
`skitch.recordCameraDevice`. Nothing is grayed out while pausing or resuming. The bar window accepts the first click (no
click is lost to activating the app).

Row 2 (always there; picking a tool draws with it, picking the tool in use again stops drawing so the apps under the
overlay take the clicks): the **mode**, a segmented control **Annotate | Use apps** (icons only: a pen, an arrow; D
toggles, Esc in the overlay goes to Use apps, and the global shortcut **⌥⇧⌘D** (Ctrl+Alt+Shift+D elsewhere,
`STUDIO_DRAW_SHORTCUT` in `shortcuts.rs`) toggles from any app: registered only while the studio is open, it sends
`studio-toggle-draw` to the bar); while annotating, the bar is outlined in the accent color and `rec-ui` frames the recorded area (neither
is in the video); while using the apps, the tools are dimmed and picking one goes back to annotating · tool buttons (`TOOL_GROUPS`) Arrow, Rectangle / Ellipse
(one button), Line (shape line), Pen / Highlighter / Smart draw (one button), Text, Step marker, Redact (B), Emoji (and, in advanced mode, Stamp) · 7 color swatches (Pink, Red, Orange, Yellow, Green, Blue,
White from `PALETTE`) · size button cycling S M L XL XXL (glyph from `ui/sizeGlyphs`; with drawings selected in the
overlay, `studio-selection` makes it show their kind and size, and a click changes theirs) · in advanced mode, the Draft style (a switch) · Undo · Clear · Fade out (a switch, on by default, kept in `skitch.recordFade`) · the pointer
control (above). Reuse the icons of `ui/icons.tsx` / `ui/toolGlyphs.ts`.

A button that holds several choices shows the current one (the picked tool, else the style's variant, else the first)
and a small arrow. The arrow opens a **popup** of icons (Rectangle, Ellipse; Pen, Highlighter, Smart draw) or, for the emoji, an
**emoji picker** (`record/EmojiPicker.tsx`: search, category tabs, the recent emoji shared with the stickers panel);
picking one draws with it. The popup is HTML in the bar's window, which grows for it (`growForPopup`: under the bar, or
above it at the bottom of the screen) and shrinks back when it closes (a pick, Esc, a press outside it, the window
losing the focus). The emoji picked is kept per viewer (`skitch.liveEmoji`).

**Advanced mode** (the switch of the main window, read when the bar opens; `toolGroups(advanced)`): the shapes' popup also
has the square-cornered Rectangle and the Triangle, and under them the fills Outline, Filled, Highlight and Spotlight (`LIVE_FILLS`;
with drawings selected, a fill changes theirs). The **Stamp** button places a ready-made stamp, picked in its popup and
kept in `skitch.liveStamp`: it shares the stamp tool with the emoji (`StudioStyle.stamp` tells which). Not offered live, as
the overlay does not see the screen's pixels: Magnifier, Measure and Crop.

When an undo brings a smart drawing back, the overlay sends the shapes it can become (`studio-shapes`) and the bar offers
them in the same kind of popup, under Undo: like the bar, macOS and Windows leave it out of the video. The bar answers with the
picked shape, or null when the popup closes (`studio-shape-pick`); the drawing then stays.

**`rec-ui`** (`record/LiveChrome.tsx`): a window over the recorded area, above the drawings and the camera, below the
bar, content-protected (macOS and Windows leave it out of the video; Linux cannot) and click-through. It shows what
must not be recorded: the selection's frame and handles, the snap guides and the marquee of the drawings (the overlay
draws none: `AnnotationLayer chrome={false}`, and sends them as `studio-chrome`), the camera's selection
(`studio-camera-box`), and the frame of the Annotate mode. Turning drawing off unselects the drawings.

The bar resizes its own window (`setSize(LogicalSize)`) to fit its rows and places itself with `placeBar`
(`record/studio.ts`; `bar_rect` in Rust for the first frame): centered on the recorded area, just above it when there
is room on its screen (below the macOS menu bar), else just below it, else inside it at the top (a whole screen or a
full-screen app: top center, over it; the bar is content-protected, so it is not in the video). Once the user drags the
bar, it stays where they put it. Width ~ the
widest row, height 44 pt per row. Shortcut keys while the bar has focus: the tool keys of `TOOL_KEYS`, D = Draw,
⌘Z / ⇧⌘Z, Space = Record / Pause. While drawing, the overlay has the keyboard: it sends the tool keys and D to the bar
(`studio-key` event), so the same shortcuts work there.

## Camera bubble (`app/src/record/CameraBubble.tsx`, window `rec-camera`)

- `getUserMedia({ video: { width: 1280, height: 720 }, audio: false })`, `<video autoplay muted playsinline>`,
  mirrored (`scaleX(-1)`), `object-fit: cover`, in a circle. Border: `style.color`, width
  `3 × SIZE_FACTORS[style.size]` px, round. Soft shadow inside the window slack.
- Drag inside the disc = move (the window follows the pointer in screen coordinates); it snaps (`snapBubble`, 14 pt)
  to the sides of the recorded area (24 pt in) and to its vertical and horizontal center lines. Drag the disc's edge
  (`onRing`, 10 pt band along the oval, resize cursor) = resize around its center, keeping its shape. Wheel / trackpad
  pinch (WebKit `gesturechange`, or wheel with ctrlKey) = scale too; each side 96 to 640 pt. The bubble starts round and
  can become an **oval** (its anchors, below); Shift held while resizing keeps it a circle. Double-click = fullscreen
  toggle.
- The border keeps the look it appeared with: the bar sends `studio-style` to the bubble only when it says hello
  (shown or shown again) and while it is selected. A click on the bubble (no drag) sends `studio-camera-pick`: the bar
  toggles the selection and tells the bubble (`studio-camera-selected`); the colors and the size then change the
  border. Picking a tool or turning drawing on (D) unselects it. The selection shows around the bubble in `rec-ui`
  (out of the video): an outline and an anchor at each corner of the bubble's box; dragging an anchor (`anchorAt`,
  `dragAnchor`) moves that corner only, the opposite one staying put. Nothing shows on the bubble itself (it would be in the video).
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
- Transparent background always, so the video shows only the strokes. Only a spotlight (advanced mode) dims the area
  around it; its dim layer fades out with the last spotlight.
- `studio-style` → `setTool` / `setStyle`; `studio-cmd` → `undo` / `redo` / `clear` (clear fades the layer out in
  250 ms, then clears); `studio-draw` on/off → `studio_draw` is called by the bar, the overlay only tracks the state.
- **Fade out** (`studio-fade`; rules in `record/fade.ts`): each drawing made while it is on stays 3 s, then fades out in
  0.5 s. The time starts when the stroke ends or the text is confirmed, and waits while the drawing is selected or edited
  and while the recording is paused. Redactions never fade. A faded drawing leaves the undo history too
  (`Annotator.forget`), and the steps go on after its number until Clear. Turning the switch off keeps what is on screen.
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

## Opening fast

The pickers and the studio windows load the same page as the app. `main.tsx` loads only the window's own view: the
pickers come with the entry file, the app and the studio views are separate chunks, and the interface strings of only
the language in use are loaded (`loadLang`). Each helper window gets a start script (`initialization_script`) that
marks it `rec-window` before its page loads, so it never shows the app's opaque background; a picker also gets
`rec-dim`, which dims the screen the moment it opens (the picker takes over once drawn). When the main window hides
before a pick, the pickers open at once; the wait for the window to be gone (`HIDE_DELAY`) comes after the pick.
