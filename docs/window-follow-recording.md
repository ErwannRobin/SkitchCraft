# Window recordings that follow the window

Extends `video-capture.md` and `recording-studio.md`.

**Record a window** records only the picked window, wherever it goes, to another screen too. Windows placed over it stay
out of the video.

| Phase | What | Status |
| --- | --- | --- |
| 1 | Shared plumbing; macOS, with the studio extras (camera bubble, drawing, blur) in the video | done, **not run on a Mac yet** |
| 2 | Windows and Linux X11 | done, X11 tested with the app in a virtual display, **not run on Windows yet** |
| 3 | Extras drawn on the video afterwards on Windows and Linux X11 | done, X11 tested with the app in a virtual display (with a made-up camera), **not run on Windows yet** |

There is no switch: window mode follows the window where the platform can, and records the window's rectangle elsewhere
(as before). **Record a sized window** still records a rectangle.

## Where it follows

`sc_capture::record::follows_windows()` (`Capabilities.video_window_follow`, `videoWindowFollow` in TypeScript):

| Platform | Needs | Otherwise |
| --- | --- | --- |
| macOS | macOS 15 (as the ScreenCaptureKit recorder) | rectangle, note in Settings |
| Windows | ffmpeg **8.1** (the `gfxcapture` source) | rectangle, note in Settings |
| Linux X11 | an ffmpeg whose `x11grab` has `-window_id`, and a compositing window manager (X11 keeps no picture of covered parts without one) | rectangle, note in Settings |
| Linux Wayland | – | window recording is not offered |

`window_extras_live()` says whether the recorder sees the extras (macOS). Elsewhere they are drawn on the video at the
end (`StudioInfo.composited`, see below).

## Following

- `Area::Window { id, rect }` is the window's id and its rectangle when picked. The recorder turns it into a rectangle
  where it cannot follow.
- `sc_capture::follow::now(id)` says where one window is: `Shown(rect)`, `Hidden` (minimised) or `Gone`. It uses
  CGWindowList, DWM or X11 directly, so it is quick enough for the recording loop (every 50 ms).
- The loop in `app/src-tauri/src/record.rs` moves the drawing overlay and the camera bubble with the window (the bubble
  keeps its place in it, clamped inside) and sends `studio-area` so that the overlays lay out again. The bar only moves
  when the window goes to another screen.
- A closed window ends the recording like **Stop**: the video is saved, with a notice.

## macOS

A ScreenCaptureKit display filter takes the target's application and this app, minus this app's windows that are not
extras and the target application's other normal windows. Its menus, pop-ups and sheets stay in the video. `sourceRect`
and `destinationRect` follow the window; a resized window is scaled into the size of the start. When the window goes to
another display, the filter is made again for that display. The extras are recognised by their window title and level.

To check on a Mac: whether the blur (`NSVisualEffectView`) comes out blurred or as a plain material.

## Windows

`gfxcapture` captures the window by its `HWND`, with `capture_border=1` (the title bar is cropped otherwise). It gives
frames only when the window changes, so `fps=30` makes the rate steady and the last picture is held to the segment's end
(`keep_still_end`; the time comes from the log of frames). The size of the start is kept, resized windows are scaled.

## Linux X11

`x11grab -window_id` captures the **client window**: the rectangle that the picker shows, without the window manager's
title bar. A window that becomes smaller, is minimised or closed ends ffmpeg with a valid file. The recorder then starts
a new segment, scaled and padded to the size of the first one, once the window is back and keeps its size. The time in
between is not in the video, and the bar shows the recording as paused.

## Extras drawn afterwards (Windows, Linux X11)

The recorder sees only the window, so the studio's windows tell the app what they show while they show it
(`Extras`, `app/src-tauri/src/record_extras.rs`), and it is drawn on the video when the recording stops. A recording
without any extra is not encoded again.

- **Drawings:** `rec-draw` sends its annotations (not a picture), with the one being drawn and the text being typed, at
  most 20 times a second (`studio_drawings`). `sc_annotate::render` draws them, at the video's scale
  (`Annotation::placed`). A clear fades out as on screen.
- **Redaction:** a solid box on screen, blurred (pixelated) in the video. It also covers 250 ms before and 150 ms after
  it was on screen, so that nothing shows if the clocks differ a little.
- **Camera bubble:** `rec-camera` sends JPEG pictures while recording, at most 30 a second and as big as they show
  (`studio_camera_picture`; no `MediaRecorder`, which WebKitGTK may lack). The app adds the bubble's place in the
  window. They are kept in one file in the recording's private folder.
- **Big pointer:** its place is logged as it is sent to the overlay.
- **Order:** the camera when it fills the window, blur, drawings, pointer, the camera bubble.
- **Clock:** the system clock. ffmpeg logs each frame of the window (`LOG_FRAMES`). A segment started at the time of the
  log's last write, less the time from the first to the last frame (`Recording::note_start`).
- **Encoding again:** every segment, at a steady 30 frames a second (`sc_engine::rewrite_video_at`), before they are
  joined. The bar shows the progress; the studio's windows are closed by then.
- **When it fails**, the video is saved without the extras, and a notice says so (the hidden areas show in it).

## Tests

- Unit: the argument builders, the planning, the filter's window list and geometry (`sc-capture`); the move math and the
  waits (`app/src-tauri/src/record.rs`); what is drawn at which time (`record_extras.rs`, `composite.test.ts`); the
  Settings note (`windowFollow.test.ts`).
- `follows_an_x11_window` (ignored: needs an X11 display with a compositor).
- By hand, on each platform: move, resize, other screen (also of another scale), minimise, close, cover with another
  window, pause and resume, microphone and computer sound, each pointer, the camera bubble dragged while following,
  drawings and blur. On macOS also: menus and sheets.
