# Window recordings that follow the window (plan)

Status: **plan, not implemented.** Extends `video-capture.md` and `recording-studio.md`.

## Goal

**Record a window** records only the picked window, wherever it goes. The video keeps following it when the window
moves (to another screen too). Windows placed over it stay out of the video. The studio extras (camera bubble, live
drawing, redaction blur) stay in the video and move with the window.

## Today

The region overlays offer the windows under the pointer (`record_windows`). A click sends only the window's
**rectangle** (`record_region_picked(rect)`), and the window is then recorded like a region
(`app/src-tauri/src/record.rs`, `run`). The video shows whatever is at that place. A window put on top of it is
recorded too. If the window moves, it leaves the video. The studio windows (`rec-draw`, `rec-camera`, `rec-ui`) are
placed on that rectangle and are recorded because they are on screen.

## Decisions

- Window mode always follows the window where the platform can (no switch). Elsewhere it stays the rectangle
  recording of today.
- The studio extras are kept and composited: live where the system can do it (macOS), afterwards elsewhere
  (phase 3).
- Work in three phases (below), each one a PR. Windows and Linux cannot be run on the development Mac: they are
  type-checked (`cargo check --target x86_64-pc-windows-msvc`) and need a manual test on real machines before
  release.

## Shared plumbing (phase 1)

### Picking the window

- `CssWindow` (sent by `record_windows`) gains `id: u64` (`WindowInfo::id`: `CGWindowID`, `HWND`, X11 id) and
  `pid`. `PickWindow` in `app/src/lib/backend.ts` gains `id`.
- `RegionPicker.tsx` sends the clicked window: `recordRegionPicked(rect, windowId | null)`. `record_region_picked`
  stores `(monitor, PhysRect, Option<u64>)` in `RecordState::picked`.

### The recorder (`crates/sc-capture/src/record.rs`)

- New `Area::Window { id: u64, rect: Rect }`: the window's id and its rectangle when picked (the recorder's units).
- `whole_screen` leaves `Area::Window` alone (no `Crop`: the video is the window).
- `plan` gets a `Window` arm per platform (below). Where following is not possible it turns the area into
  `Area::Rect(rect)` (the behaviour of today), so callers need no special case.
- `pub fn follows_windows() -> bool`, exposed as `Capabilities.video_window_follow` (`videoWindowFollow` in TS).
  `pub fn window_extras_live() -> bool`: true where the extras are composited live (macOS).
- `Recording::set_extras(ids: &[u64])`: the studio windows that must be in the video (macOS; a no-op elsewhere).
  It is called when the camera is turned on or off. It applies live (`updateContentFilter`) or, failing that, from
  the next segment, the way `set_audio` does.
- A window that closes ends the recording like **Stop** (the video is saved), not like a recorder failure. Each
  runner reports `Ended::WindowClosed` separately from `has_exited` failures.

### Following the window (app side)

- `sc_capture::window_list::rect_of(id) -> Option<(Rect, Visible)>`: a fast query for one window (no `osascript`):
  - macOS `CGWindowListCreateDescriptionFromArray` (objc2-core-graphics), `kCGWindowBounds` and `kCGWindowIsOnscreen`;
  - Windows `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)` and `IsIconic` / `IsWindowVisible`;
  - X11 `xwininfo -id` (good enough at 4 Hz; an X11 crate can come later).
- In `run`, a tracker thread polls `rect_of` (60 ms on macOS and Windows, 250 ms on X11) while the studio is open.
  When the rectangle changes:
  - `rec-draw` and `rec-ui` get the new rectangle (`place`). The drawings keep their place against the window's top
    left corner. The overlays get a `studio-area` event so they lay out again.
  - `rec-camera` moves by the same offset (its offset from the window is kept, clamped inside the window).
  - `rec-bar` stays where it is, unless the window went to another screen: it then goes to that screen.
  - `Studio::area` and `StudioInfo::area` are updated (`studio_info` stays correct).
- Window minimised or hidden: the studio windows hide and the video holds its last frame. They come back with the
  window.

## macOS (phase 1): follow plus live extras

ScreenCaptureKit records a chosen set of windows, which WindowServer composites as on screen, so the extras go into
the video live.

- New `screen_mac::start_window(target, extras, pointer, mic, device, path)` beside `start`, sharing its writer and
  output code (`Output`, `video_settings`, `end`).
- Filter: `SCContentFilter initWithDisplay:includingApplications:exceptingWindows:` with the target's application
  and this app, minus:
  - this app's windows that are not extras: main window, `rec-bar`, `rec-ui`, the region overlays;
  - the target app's other normal windows (layer 0, not the target).
  The target app's menus, pop-ups, sheets and tooltips (separate windows above layer 0) stay in, so its drop-down
  lists and context menus show in the video. (`includingWindows:` with only the target would drop them.)
- Configuration: `sourceRect` = the window's frame in the display's points. Output `width` / `height` = the frame at
  start × `pointPixelScale`, even (HEVC above 4096, as in `start`). `preservesAspectRatio` true, `showsCursor` from
  `pointer` (the big pointer works as today: the system draws it).
- Moves: the tracker (above) calls `Screen::follow(rect)`, which `updateConfiguration`s `sourceRect`. A resize
  changes the `sourceRect` size, and ScreenCaptureKit scales it into the fixed output size, keeping the aspect ratio.
- Another screen: when the window's centre crosses to another display, `updateContentFilter` with that display (the
  output size stays).
- The extras' `CGWindowID`s come from `NSWindow.windowNumber` of `rec-draw` and `rec-camera` (main thread). The
  camera bubble opens after the recorder starts, so `set_extras` updates the filter live.
- Redaction blur (`NSVisualEffectView`, behind-window blending): to verify. WindowServer should blur what is behind
  the overlay, which is the window's content once the window is in front. If the capture shows a plain material
  instead, the overlay falls back to its black box while following (`data-blur` off).
- Needs macOS 15 (as `screen_mac::available`: the microphone through ScreenCaptureKit). Older macOS keeps the
  rectangle recording.
- A closed window: `SCStreamDelegate stream:didStopWithError:` → `Ended::WindowClosed`.

## Windows (phase 2): follow, extras later

- ffmpeg 8.0 and later has `gfxcapture`, a Windows.Graphics.Capture source that captures one window by its `HWND`.
  Found with `ffmpeg -hide_banner -filters` (cached like `h264_encoder`). The filter's output is D3D11 frames:
  ```
  -filter_complex "gfxcapture=hwnd=<HWND>:max_framerate=30:capture_cursor=<0|1>:display_border=0:resize_mode=scale_aspect:width=<W>:height=<H>,hwdownload,format=bgra,format=yuv420p[v]"
  -thread_queue_size 512 -f dshow -i audio=<mic>   (when the microphone is on)
  -map [v] -map 0:a:0 …
  ```
  The microphone becomes input **0** (the video is no longer an input): `ffmpeg_args` gains `Grab::Window(hwnd)` and
  the maps are counted from there. `W`×`H` = the picked rectangle, even.
- The computer's sound (WASAPI loopback, `sound_win`) is unchanged: it is mixed in when the segment ends.
- Windows 10 2004 and later can drop the yellow capture border (`display_border=0`). On older systems the border
  shows on screen but not in the video.
- A window that closes makes `gfxcapture` return EOF: ffmpeg finishes the file and exits 0 → `Ended::WindowClosed`.
- No `gfxcapture` (ffmpeg 7 or older): rectangle recording, and a note in Settings: "Update ffmpeg to version 8 or
  later so that window recordings follow the window."
- Extras: until phase 3, a recording that follows a window offers no camera, drawing or blur (the bar hides those
  buttons and shows a hint). The big pointer is drawn by the drawing overlay on Windows, so it falls back to the
  normal pointer.

## Linux X11 (phase 2): follow, extras later

- `ffmpeg -f x11grab -window_id 0x<id> -draw_mouse <0|1> -framerate 30 -i <DISPLAY>`, with no `-video_size` (the
  window's size at start), then `-vf crop=trunc(iw/2)*2:trunc(ih/2)*2` (H.264 needs an even size).
- `_NET_CLIENT_LIST` gives the client window, without the window manager's title bar. To record what was picked
  (title bar included), use the top-level frame: the ancestor of the client that is a child of the root
  (`xwininfo -tree`).
- The capture size is fixed at start. A window that shrinks or is unmapped makes `xcb_get_image` fail, and ffmpeg
  stops. The runner sees the window still alive (`rect_of`), so it ends the segment and starts the next one at the
  new size. When the segments are joined, the ones of another size are scaled and padded to the first one's size
  (`concat_videos` gains a fit step).
- Without a compositing window manager, windows over the target show in the video (X11 keeps no picture of hidden
  parts). Settings shows a note when `_NET_WM_CM_S<screen>` has no owner.
- Extras: as on Windows until phase 3.
- Wayland: no change (window recording is not offered). A later step could use the ScreenCast portal's window source.

## Phase 3: extras composited afterwards (Windows, Linux)

The recorder captures only the window, so the extras are recorded beside it and drawn onto the video when the
segment ends, with `sc_engine::rewrite_video` (a callback per frame) and `blend_over`.

- **Drawings (and redaction boxes):** the drawing overlay sends a snapshot of its layer (`canvas.toBlob`, PNG,
  window-relative) after each change, at most 10 per second while a stroke is drawn, with a timestamp from the
  segment's start (`studio_extra_frame`). Stored in the segment folder as `draw-<n>-<ms>.png`. The video frame at
  time *t* gets the last snapshot at or before *t*.
- **Camera bubble:** the camera page records its stream with `MediaRecorder` (WebM) and logs the bubble's
  rectangle (window-relative) with timestamps (moves, resizes, full window). When the segment ends, the WebM is
  decoded (ffmpeg) to frames, masked to a circle, and blended at the logged rectangle.
- **Redaction blur:** the boxes' timeline is logged, and the box is blurred in the video frame
  (`imageproc`-style box blur) instead of the black box.
- **Clock:** every extra carries host-monotonic time. The segment's start is the recorder's first frame (from
  ffmpeg's `-progress` / first file write). The offset is checked against the audio's end, as `sound_win` does.
- **Risks:** WebKitGTK's `MediaRecorder` (Linux) may be missing or need a flag. The fallback then is an ffmpeg
  `v4l2` camera input in the recorder process, which may compete with the webview for the camera. Re-encoding adds
  a few seconds per minute of video when stopping, so the bar shows "Finishing…" with progress (`rewrite_video`'s
  `progress`).

## Strings (i18n)

New user-visible strings, each through `t()` and translated in every `app/src/i18n/locales/*` file, in their own
`i18n:` commit:

- "Update ffmpeg to version 8 or later so that window recordings follow the window."
- "Camera, drawing and blur are not available while following a window on this system." (phase 2 only)
- "Without a compositing window manager, windows over the recorded one appear in the video." (Linux)
- "The recorded window was closed: the video was saved."

## Tests

- Unit (`record.rs`): `gfxcapture` and `x11grab -window_id` argument builders (inputs, maps with and without
  microphone, cursor flag, even sizes); `plan` turning `Area::Window` into `Area::Rect` where following is
  unavailable; `whole_screen` leaving windows alone.
- Unit (app): the tracker's move math (overlay rectangles, camera offset clamped inside the window, bar moved only on
  a screen change); `record_region_picked` with and without a window id.
- Ignored integration test (macOS, needs the Screen Recording permission): open a TextEdit window, start
  `start_window`, move it with AppleScript, cover it with another window, and check the video's size and that a
  sampled pixel of the covering window is absent.
- Manual checklist per platform: move, resize, other screen, minimise, close, cover with another window, pause and
  resume, microphone and computer sound, pointer Normal / Big / Hidden, camera bubble dragged while following.

## Docs to update when implementing

- `video-capture.md`: the scope line ("no window recording") and the recorder table.
- `recording-studio.md`: "a click records that window's rectangle (it does not follow the window if it moves)".

## Open questions

- macOS: are the target app's other normal windows left out (as planned) or kept? Leaving them out hides a second
  document window that the user drags over the recorded one, which seems right.
- A window resized while recording: keep the first size and scale (planned), or grow the video? Growing would need
  a new segment and a fit step on every platform.
