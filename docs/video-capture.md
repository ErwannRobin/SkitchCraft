# Video capture (screen recording)

The start screen's **Image / Video** switch turns the Region / Window / Screen buttons into recorders. The capture
menu in the top bar and the command palette also offer **Record region…** and **Record screen**. When the recording
stops, the video is saved and opens in the annotation workspace (see `annotate-video.md`).

Scope: **screen**, **region** and **window** (the video follows the window where the platform can, see
`window-follow-recording.md`). The microphone, the computer's own sound, a camera bubble and
live drawing are optional and described in `recording-studio.md`; without them a recording has no sound.

## Full-screen apps and record shortcuts

A recording can show an app in full screen, or a screen with a full-screen app on it:

- **Record shortcuts** (Settings ▸ Capture, global like the capture shortcuts): **Record region** (default ⌥⇧⌘2,
  Windows Alt+Shift+PrintScreen), **Record screen** (default ⌥⇧⌘1, Windows Ctrl+Alt+PrintScreen) and **Record a
  window** (no default). Unlike the capture shortcuts they do not bring this app's window forward: the main window gets
  `record-shortcut` and starts the recording where the user is (the picker opens over the full-screen app; a screen
  recording takes the screen under the pointer). The window is only shown first when it has something to say: no
  recorder installed, no Screen Recording permission, or that mode cannot be recorded here. As before, any capture or
  record shortcut stops a running recording. A saved set of shortcuts without the record keys gets their defaults.
- **macOS Spaces:** every helper window (`rec-region-*`, `rec-screen-*`, `rec-bar`, `rec-draw`, `rec-camera`) joins
  all Spaces, full-screen ones included (`NSWindowCollectionBehavior` `CanJoinAllSpaces | FullScreenAuxiliary`,
  `join_all_spaces` in `app/src-tauri/src/record.rs`). The pickers show over a full-screen app, and the bar stays on
  screen when the user swipes to a full-screen app after starting a recording from the main window.
- **macOS activation policy and focus** (checked on macOS 26 with a test app in full screen and a second process
  showing an overlay): a *regular* app's window does not appear on another app's full-screen Space at all; an
  *accessory* app's all-Spaces window does, also when the policy is switched at run time; and *activating* the app
  (focusing one of its windows) can still switch to the desktop. So while `record_screen` runs the app is an accessory
  app (`ActivationPolicy::Accessory`, no Dock icon; regular again at the end), and on macOS the pickers are never
  focused (`FOCUS_PICKERS`): the backend sends the region picker the pointer's place (`record-pointer`, CSS px of
  that picker, to outline the window under it) and the screen picker the screen under the pointer (`record-hover`),
  and Esc is a global shortcut while picking (it cancels). Clicks and drags reach an unfocused picker
  (`accept_first_mouse`).
- Windows and Linux: always-on-top windows already show over full-screen (borderless) apps. Exclusive full-screen games
  on Windows may record black with `gdigrab` (not handled).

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
   | Windows | `ffmpeg -f gdigrab` (the installed one, else the one shipped with the app) | `.mp4` |
   | Linux X11 | `ffmpeg -f x11grab` | `.mp4` |
   | Linux Wayland (wlroots) | `wf-recorder -g <slurp geometry>` | `.mp4` |

   A followed window has its own recorders: ScreenCaptureKit on macOS 15, ffmpeg `gfxcapture` (8.1) on Windows, `x11grab
   -window_id` on X11 (`window-follow-recording.md`).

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

- **Windows:** the installer ships `ffmpeg.exe` (decision D25), so this only shows in a development build or when the
  file is gone (an antivirus). The sheet gives `winget install --id Gyan.FFmpeg -e` with a Copy button; the app never
  installs anything itself (a hidden winget looked like malware to Avast).
- **Linux:** the install command for the package manager found (`apt`, `dnf`, `pacman`, `zypper`), with Copy. Fedora
  gets `ffmpeg-free`. Wayland asks for `wf-recorder slurp`. No automatic install: it needs an admin password.
- A link to the download page, and **Check again**, which reads the capabilities again (no restart). When recording
  works, **Start recording** starts the recording that was asked for.

winget's PATH change only reaches processes started after it, so `sc_ffmpeg::find` also
looks in `%LOCALAPPDATA%\Microsoft\WinGet\Links` and the package's own `bin` folder.

Encoder (`sc_ffmpeg::Encoder`): libx264 when the build has it, else Windows' own (`h264_mf`, tried on two frames of the
recording's size first), the Mac's (`h264_videotoolbox`), libopenh264 (Fedora's `ffmpeg-free` has no libx264), else the
built-in `mpeg4`.

## Code

- `crates/sc-capture/src/record.rs`: recorders, command lines, start / stop / discard; `Capabilities.video_modes`
  and `video_system_picker`.
- `app/src-tauri/src/shortcuts.rs`: the global capture and record shortcuts (`ShortcutKey`, `record-shortcut`).
- `app/src-tauri/src/record.rs`: `record_screen`, `record_region_picked`, `record_screen_picked`, `stop_recording`,
  `pause_recording`, `record_status`, `cancel_recording`;
  the helper windows (`rec-*`, capability `capabilities/recording.json`) never receive app-level events.
- `app/src/record/`: the bar, the region picker and the screen picker views, `useRecording` (state shared by the bar
  and `platform/RecordStatus.tsx`) (`main.tsx` picks the view from the window label);
  `platform/usePlatform.ts` `record()`; `platform/RecordStatus.tsx`.
- Screenshots use the same overlays (`Picking` in `record.rs`, `region_offer`, `region_moved`, `region_escape`,
  `region_switch`, `region_dragging`, `capture_region_again`; decision D13): neither starts while the other is on. On
  macOS, where the overlays are not focused, Space and Enter are global shortcuts while picking, like Esc.
- "Capture sized window" and "Record sized window" pick their window there too (`pick_sized_window`; `region_offer`'s
  `sized` is the asked size), or take one chosen by name in the sheet (`sizable_windows`, for a window that others cover), then
  resize it (`sc_capture::sized`).

## Not verified on real hardware yet

macOS 26 (Apple silicon) checked by hand: `screencapture -v` always records the pointer, `-C` or not; the
ScreenCaptureKit recorder (`screen_mac`) records a display without it, and the paused/resumed segments join
(`records_segments_on_macos`, ignored test). Only the Linux X11 path is tested end to end here (Xvfb + ffmpeg, `records_an_x11_display`; the computer's sound and
the microphone through PulseAudio were checked by hand with null sinks). Also to check: helper windows over a
full-screen app's Space on macOS, and the record shortcuts there. To check on a Mac and a
Windows PC: the stop signal of `screencapture -v`, the region coordinates on HiDPI and mixed-DPI setups, the
transparent overlay above the macOS menu bar, gdigrab offsets with display scaling, and the
quality of `h264_mf` with the shipped ffmpeg (Wine has no H.264 encoder to try it with).
