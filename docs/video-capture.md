# Video capture (screen recording)

The start screen's **Image / Video** switch turns the Region / Window / Screen buttons into recorders. The capture
menu in the top bar and the command palette also offer **Record region…** and **Record screen**. When the recording
stops, the video is saved and opens in the annotation workspace (see `annotate-video.md`).

Scope: **screen** and **region**, no window recording. The microphone, a camera bubble and live drawing are optional
and described in `recording-studio.md`; without them a recording has no sound.

## Flow

1. **Area.** Screen: with one monitor, that monitor; with several, a transparent overlay (`rec-screen-<n>`) covers
   each one and the user clicks the screen to record (Esc or right click cancels; the first click works on an
   overlay that is not focused; the overlay under the pointer is focused, so its highlight and Esc work). Region: a transparent, always-on-top overlay (`rec-region-<n>`) covers every monitor
   and the user drags a rectangle on any of them (Esc or right click cancels). On macOS the helper windows are placed
   in points, so screens of different scales (a 1x screen next to Retina ones) line up. On Wayland an app cannot cover the whole
   desktop, so the system picker is used instead (`slurp`; `slurp -o` to click a screen).
2. **Recorder.** `sc_capture::record::start` runs the recorder process:

   | Platform | Recorder | File |
   | --- | --- | --- |
   | macOS | `/usr/sbin/screencapture -v -x -R x,y,w,h` (Screen Recording permission) | `.mov` |
   | Windows | `ffmpeg -f gdigrab` (ffmpeg on `PATH`) | `.mp4` |
   | Linux X11 | `ffmpeg -f x11grab` | `.mp4` |
   | Linux Wayland (wlroots) | `wf-recorder -g <slurp geometry>` | `.mp4` |

   macOS records the **whole screen** under a picked region (`-R` with that screen's bounds): `screencapture -R` with a
   smaller rectangle dims the rest of the desktop while it records, the studio's bar too. The video is cut down to the
   region on stop (`sc_engine::crop_video`: an AVFoundation video composition export on the GPU, frame by frame when
   that fails; the whole screen is kept if the cut fails).
   Units of the area: points on macOS, physical pixels elsewhere. ffmpeg encodes H.264 yuv420p at 30 fps with an
   even frame size. A recorder that exits in the first 0.7 s is reported as an error with the end of its log.
3. **Recording bar.** A small always-on-top window (`rec-bar`), on the recorded monitor, shows the elapsed time, **Stop** and **Discard**. It is
   created with `content_protected`, so macOS and Windows leave it out of the video; on Linux it is placed outside the
   recorded region when it fits. Any global capture shortcut also stops the recording. **Stop** turns the bar into
   "Stopping recording…" at once (the recorder still has to finish its file).
   **Pause / Resume:** a pause ends the recorder process (that segment is kept), resuming starts a new one; the time
   shown excludes the pauses. The state (`recording`, `pausing`, `paused`, `resuming`, `stopping`) reaches the bar
   and the main window through the `record-state` event (`record_status` for a window that opens later). On stop the
   segments are joined without re-encoding by `sc_engine::concat_videos` (AVFoundation passthrough on macOS, the
   ffmpeg concat demuxer elsewhere; no pause button on Wayland without ffmpeg), then cut to the region (macOS).
4. **Stop.** ffmpeg gets `q` on stdin; screencapture and wf-recorder SIGINT (screencapture ignores a key sent
   through a pipe). The file is moved
   to `<Videos>/SkitchCraft/Screen Recording <date> at <time>.<ext>` (never over an existing file) and the main
   window opens it. Discard kills the recorder and deletes the temporary file.

The main window is hidden while recording when Settings ▸ "Hide the window while capturing" is on (the default);
otherwise it shows a "Recording…" status with Stop and Discard.

## Missing tools

When no recorder is found (`video_modes` empty), the Region and Screen record buttons and commands stay on and open
the **Set up video recording** sheet (`platform/RecordSetupSheet.tsx`, data from `sc_capture::record::setup`):

- **Windows:** **Install for me** runs `winget install --id Gyan.FFmpeg -e` (no console window, agreements
  accepted), when winget exists. The command is also shown with a Copy button.
- **Linux:** the install command for the package manager found (`apt`, `dnf`, `pacman`, `zypper`), with Copy. Fedora
  gets `ffmpeg-free`. Wayland asks for `wf-recorder slurp`. No automatic install: it needs an admin password.
- A link to the download page, and **Check again**, which reads the capabilities again (no restart). When recording
  works, **Start recording** starts the recording that was asked for.

winget's PATH change only reaches processes started after it, so `find_ffmpeg` (in `sc-capture` and `sc-engine`) also
looks in `%LOCALAPPDATA%\Microsoft\WinGet\Links` and the package's own `bin` folder.

Encoder: ffmpeg uses libx264 when its build has it, else libopenh264 (Fedora's `ffmpeg-free` has no libx264), else
the built-in `mpeg4`.

## Code

- `crates/sc-capture/src/record.rs`: recorders, command lines, start / stop / discard; `Capabilities.video_modes`
  and `video_system_picker`.
- `app/src-tauri/src/record.rs`: `record_screen`, `record_region_picked`, `record_screen_picked`, `stop_recording`,
  `pause_recording`, `record_status`, `cancel_recording`;
  the helper windows (`rec-*`, capability `capabilities/recording.json`) never receive app-level events.
- `app/src/record/`: the bar, the region picker and the screen picker views, `useRecording` (state shared by the bar
  and `platform/RecordStatus.tsx`) (`main.tsx` picks the view from the window label);
  `platform/usePlatform.ts` `record()`; `platform/RecordStatus.tsx`.

## Not verified on real hardware yet

Only the Linux X11 path is tested end to end here (Xvfb + ffmpeg, `records_an_x11_display`). To check on a Mac and a
Windows PC: the stop signal of `screencapture -v`, the region coordinates on HiDPI and mixed-DPI setups, the
transparent overlay above the macOS menu bar, and gdigrab offsets with display scaling.
