# Video capture (screen recording)

The start screen's **Image / Video** switch turns the Region / Window / Screen buttons into recorders. The capture
menu in the top bar and the command palette also offer **Record region…** and **Record screen**. When the recording
stops, the video is saved and opens in the annotation workspace (see `annotate-video.md`).

Scope of this first version: **screen** and **region**, no sound, no window recording.

## Flow

1. **Area.** Screen: the monitor under the pointer. Region: a transparent, always-on-top window (`rec-region`) covers
   that monitor and the user drags a rectangle (Esc or right click cancels). On Wayland an app cannot cover the whole
   desktop, so the system picker is used instead (`slurp`; `slurp -o` to click a screen).
2. **Recorder.** `sc_capture::record::start` runs the recorder process:

   | Platform | Recorder | File |
   | --- | --- | --- |
   | macOS | `/usr/sbin/screencapture -v -x -R x,y,w,h` (Screen Recording permission) | `.mov` |
   | Windows | `ffmpeg -f gdigrab` (ffmpeg on `PATH`) | `.mp4` |
   | Linux X11 | `ffmpeg -f x11grab` | `.mp4` |
   | Linux Wayland (wlroots) | `wf-recorder -g <slurp geometry>` | `.mp4` |

   Units of the area: points on macOS, physical pixels elsewhere. ffmpeg encodes H.264 yuv420p at 30 fps with an
   even frame size. A recorder that exits in the first 0.7 s is reported as an error with the end of its log.
3. **Recording bar.** A small always-on-top window (`rec-bar`) shows the elapsed time, **Stop** and **Discard**. It is
   created with `content_protected`, so macOS and Windows leave it out of the video; on Linux it is placed outside the
   recorded region when it fits. Any global capture shortcut also stops the recording.
4. **Stop.** ffmpeg gets `q` on stdin; screencapture a key press, then SIGINT; wf-recorder SIGINT. The file is moved
   to `<Videos>/SkitchCraft/Screen Recording <date> at <time>.<ext>` (never over an existing file) and the main
   window opens it. Discard kills the recorder and deletes the temporary file.

The main window is hidden while recording when Settings ▸ "Hide the window while capturing" is on (the default);
otherwise it shows a "Recording…" status with Stop and Discard.

## Code

- `crates/sc-capture/src/record.rs`: recorders, command lines, start / stop / discard; `Capabilities.video_modes`
  and `video_system_picker`.
- `app/src-tauri/src/record.rs`: `record_screen`, `record_region_picked`, `stop_recording`, `cancel_recording`;
  the helper windows (`rec-*`, capability `capabilities/recording.json`) never receive app-level events.
- `app/src/record/`: the bar and the region picker views (`main.tsx` picks the view from the window label);
  `platform/usePlatform.ts` `record()`; `platform/RecordStatus.tsx`.

## Not verified on real hardware yet

Only the Linux X11 path is tested end to end here (Xvfb + ffmpeg, `records_an_x11_display`). To check on a Mac and a
Windows PC: the stop signal of `screencapture -v`, the region coordinates on HiDPI and mixed-DPI setups, the
transparent overlay above the macOS menu bar, and gdigrab offsets with display scaling.
