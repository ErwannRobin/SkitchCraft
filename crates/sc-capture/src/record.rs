//! Screen recording (video capture) through a recorder process.
//!
//! - macOS: `/usr/sbin/screencapture -v` (needs the Screen Recording permission), a `.mov`.
//! - Windows: `ffmpeg -f gdigrab` (ffmpeg on `PATH`), an `.mp4`.
//! - Linux X11: `ffmpeg -f x11grab`, an `.mp4`.
//! - Linux Wayland (wlroots: Sway, Hyprland…): `wf-recorder`, the area picked with `slurp`, an `.mp4`.
//!
//! A window ([`Area::Window`]) is recorded alone, wherever it goes, where [`follows_windows`]: macOS 15+ with
//! ScreenCaptureKit, Windows with ffmpeg 8.1+ (`gfxcapture`), Linux X11 with `x11grab -window_id` under a compositing
//! manager. Elsewhere the rectangle it had is recorded.
//!
//! The caller says what to record: an [`Area::Rect`] it picked itself (its own region overlay, or the monitor under
//! the pointer), or [`Area::Pick`] where the system picker (`slurp`) is used. [`rect_from_app`] tells which one the
//! platform wants. The microphone is recorded when asked ([`Audio::mic`]): macOS `screencapture -g` (`-G <id>`), ffmpeg
//! with a PulseAudio (Linux) or DirectShow (Windows) input, `wf-recorder -a` (`--audio=<source>`); [`audio_inputs`]
//! lists the microphones, [`Audio::mic_device`] picks one (else the default input). The computer's own sound ([`Audio::system`]):
//! Linux through the PulseAudio monitor of the default output (ffmpeg, wf-recorder); macOS (ScreenCaptureKit, 13+) and
//! Windows (WASAPI loopback) capture it beside the recorder and mix it into each segment when the segment ends.

use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};

use crate::follow::WindowNow;
use crate::{CaptureError, CaptureMode};

/// Title of the studio's control bar: a recorder that sees it leaves it out of the video.
pub const BAR_TITLE: &str = "Recording";
/// Titles of the studio's windows that belong in the video (above the normal windows): the live drawings and the
/// camera. A recorder that follows a window takes them along with it ([`window_extras_live`]).
pub const DRAW_TITLE: &str = "Drawing";
pub const CAMERA_TITLE: &str = "Camera";

/// Frames per second of the recordings made with ffmpeg.
const FPS: u32 = 30;
/// How long a recorder may take to start before it counts as started (it fails fast when it cannot record).
const START_CHECK: Duration = Duration::from_millis(700);
/// How long a recorder may take to finish writing its file after being told to stop.
const STOP_TIMEOUT: Duration = Duration::from_secs(20);
const POLL: Duration = Duration::from_millis(50);

/// The sound a recording takes.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Audio {
    /// The microphone ([`Audio::mic_device`], else the default input).
    pub mic: bool,
    /// Which microphone: an [`AudioInput::id`] (`None`: the default input). The caller keeps it to a listed one.
    pub mic_device: Option<String>,
    /// The computer's own sound: what it plays on its default output.
    pub system: bool,
}

#[cfg(target_os = "macos")]
use crate::sound_mac as tap;
#[cfg(windows)]
use crate::sound_win as tap;

/// PulseAudio source of the microphone: the default input.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const PULSE_MIC: &str = "default";
/// PulseAudio source of the computer's sound: the monitor of the default output (PipeWire serves it too).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const PULSE_SYSTEM: &str = "@DEFAULT_MONITOR@";

/// A rectangle on the desktop. Units: points on macOS (global, origin at the top left of the main display),
/// physical pixels elsewhere (global desktop coordinates).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// What to record.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Area {
    /// This rectangle (see [`Rect`] for its units).
    Rect(Rect),
    /// This window ([`crate::window_list::WindowInfo::id`]) alone, wherever it goes, where [`follows_windows`]; else
    /// its rectangle when it was picked. The video keeps the size of that rectangle.
    Window { id: u64, rect: Rect },
    /// Let the system picker choose: a region (`Region`) or a whole screen (`Screen`). Only when
    /// [`rect_from_app`] is false.
    Pick(CaptureMode),
}

/// The part of the recorded screen that is kept, as fractions of that screen from its top left (0..=1). macOS records
/// the whole screen under a picked region (`screencapture -R` dims the rest of the desktop while it records, the
/// studio's own bar too) and the video is cut down to the region when the recording is saved.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Crop {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// How the recorder is told to stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stop {
    /// ffmpeg: `q` on its standard input (not used on macOS, which records with screencapture).
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    Quit,
    /// SIGINT (screencapture, wf-recorder). screencapture ignores a key sent through a pipe.
    #[cfg_attr(windows, allow(dead_code))]
    Interrupt,
}

/// A running recorder: a process, or (macOS, pointer left out) a ScreenCaptureKit stream in this process.
enum Runner {
    Process(Child),
    #[cfg(target_os = "macos")]
    Native(crate::screen_mac::Screen),
}

impl Runner {
    /// True once a recorder process ended (on its own, it failed). A stream runs until stopped.
    fn has_exited(&mut self) -> bool {
        match self {
            Runner::Process(c) => !matches!(c.try_wait(), Ok(None)),
            #[cfg(target_os = "macos")]
            Runner::Native(_) => false,
        }
    }

    /// Ends the recorder at once (its file is not finished).
    fn kill(self) {
        match self {
            Runner::Process(mut c) => {
                let _ = c.kill();
                let _ = c.wait();
            }
            #[cfg(target_os = "macos")]
            Runner::Native(screen) => drop(screen),
        }
    }
}

/// A recording in progress, made of segments: [`Recording::pause`] ends the current recorder, [`Recording::resume`]
/// starts a new one, and [`Recording::finish`] joins the segments. Dropping it without `finish` discards it.
pub struct Recording {
    /// The running recorder, `None` while paused.
    child: Option<Runner>,
    /// How to start a recorder; the output path is the last argument.
    plan: Plan,
    /// What is recorded (a picked area keeps its plan: only the microphone flag changes).
    area: Area,
    /// The part of the recorded screen to keep (`None`: all of it).
    crop: Option<Crop>,
    /// The pixels of the first ScreenCaptureKit segment, kept by the next ones when they follow a window.
    #[cfg(target_os = "macos")]
    native_size: Option<(usize, usize)>,
    /// The sound recorded (by the next segment when paused).
    audio: Audio,
    /// The video shows the pointer.
    pointer: bool,
    /// The computer's sound of the running segment, captured beside the recorder and mixed into the segment when it
    /// ends (macOS, Windows; Linux records it through the recorder itself).
    #[cfg(any(target_os = "macos", windows))]
    tap: Option<tap::Tap>,
    /// Finished segments, in order.
    parts: Vec<PathBuf>,
    /// When each of them started ([`Recording::rewrite`]; `None`: not known).
    starts: Vec<Option<SystemTime>>,
    /// The first picture of the running segment came at this time.
    started: Option<SystemTime>,
    /// The segment being recorded.
    out: PathBuf,
    err: PathBuf,
    // Private folder (0700) holding the segments until `finish` saves the video.
    dir: tempfile::TempDir,
}

impl Drop for Recording {
    fn drop(&mut self) {
        if let Some(mut child) = self.child.take()
            && !child.has_exited()
        {
            child.kill();
        }
    }
}

/// File extension of the videos this platform records (`mov` or `mp4`).
pub fn extension() -> &'static str {
    if cfg!(target_os = "macos") {
        "mov"
    } else {
        "mp4"
    }
}

/// True when the caller passes [`Area::Rect`] (it shows its own region picker); false when the system picker is
/// used through [`Area::Pick`] (Wayland, where an app cannot place a window over the whole desktop).
pub fn rect_from_app() -> bool {
    #[cfg(target_os = "linux")]
    {
        crate::linux::session() != crate::linux::Session::Wayland
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

/// True when a recording of a window ([`Area::Window`]) follows it and leaves out the windows over it: macOS 15+,
/// Windows with an ffmpeg that has `gfxcapture` (8.1+), Linux X11 under a compositing manager (without one, X11 keeps
/// no picture of a window's hidden parts). The ffmpeg lookups are cached.
pub fn follows_windows() -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::screen_mac::available()
    }
    #[cfg(windows)]
    {
        find_ffmpeg().is_some_and(|f| grabs_windows(&f))
    }
    #[cfg(target_os = "linux")]
    {
        rect_from_app()
            && crate::linux::composited()
            && find_ffmpeg().is_some_and(|f| grabs_windows(&f))
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        false
    }
}

/// True when the studio's windows over a followed window (drawings, camera) are in its video: macOS, where the system
/// composites them. Elsewhere the recorder sees the window alone.
pub fn window_extras_live() -> bool {
    cfg!(target_os = "macos")
}

/// Modes that can be recorded on this machine (empty: no recorder found), with a note for Settings.
pub(crate) fn modes() -> (Vec<CaptureMode>, Option<String>) {
    let (mut modes, note) = base_modes();
    // a window is picked on the app's own overlays
    if !modes.is_empty() && rect_from_app() && crate::window_list::available() {
        modes.push(CaptureMode::Window);
    }
    (modes, note)
}

fn base_modes() -> (Vec<CaptureMode>, Option<String>) {
    let both = vec![CaptureMode::Screen, CaptureMode::Region];
    #[cfg(target_os = "macos")]
    {
        (both, None)
    }
    #[cfg(windows)]
    {
        match find_ffmpeg() {
            Some(_) => (both, Some("Screen recordings use ffmpeg.".into())),
            None => (
                Vec::new(),
                Some("Install ffmpeg (and add it to PATH) to record the screen.".into()),
            ),
        }
    }
    #[cfg(target_os = "linux")]
    {
        if crate::linux::session() == crate::linux::Session::Wayland {
            if !crate::wayland::screen_capture() {
                (
                    Vec::new(),
                    Some("This desktop does not let apps record the screen.".into()),
                )
            } else if which("wf-recorder").is_some() && which("slurp").is_some() {
                (
                    both,
                    Some("Screen recordings use wf-recorder and slurp.".into()),
                )
            } else {
                (
                    Vec::new(),
                    Some(
                        "To record the screen on Wayland, install wf-recorder and slurp (Sway, Hyprland and other wlroots desktops)."
                            .into(),
                    ),
                )
            }
        } else if find_ffmpeg().is_some() {
            (both, Some("Screen recordings use ffmpeg.".into()))
        } else {
            (
                Vec::new(),
                Some("Install ffmpeg to record the screen.".into()),
            )
        }
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        let _ = both;
        (Vec::new(), None)
    }
}

/// Starts recording, with the sound of `audio` (a resume after a pause keeps it; [`Recording::set_audio`] changes
/// it). `pointer`: the video shows the pointer; false leaves it out where [`can_hide_pointer`] (elsewhere it is
/// shown anyway). `paused`: ready but not recording yet, [`Recording::resume`] starts the first segment. `Ok(None)`: the
/// user dismissed the system picker. Blocks only while that picker is open (polling `cancel`) and for a short check
/// that the recorder really started.
pub fn start(
    area: Area,
    audio: Audio,
    pointer: bool,
    paused: bool,
    cancel: &AtomicBool,
) -> Result<Option<Recording>, CaptureError> {
    #[cfg(target_os = "macos")]
    if crate::macos::permission() != crate::Permission::Granted {
        return Err(CaptureError::PermissionDenied);
    }
    let dir = tempfile::Builder::new()
        .prefix("sc-record-")
        .tempdir()
        .map_err(|e| CaptureError::Failed(format!("cannot create a temporary folder: {e}")))?;
    let out = segment_path(dir.path(), 0);
    let area = match area {
        Area::Window { rect, .. } if !follows_windows() => Area::Rect(rect),
        a => a,
    };
    let (area, crop) = whole_screen(area);
    let pointer = pointer || !can_hide_pointer();
    let Some(plan) = plan(area, &audio, pointer, &out, cancel)? else {
        return Ok(None);
    };
    let mut rec = Recording {
        child: None,
        plan,
        area,
        crop,
        #[cfg(target_os = "macos")]
        native_size: None,
        audio,
        pointer,
        #[cfg(any(target_os = "macos", windows))]
        tap: None,
        parts: Vec::new(),
        starts: Vec::new(),
        started: None,
        out,
        err: dir.path().join("recorder.log"),
        dir,
    };
    if !paused {
        rec.spawn()?;
    }
    Ok(Some(rec))
}

/// True when a recording can leave the pointer out: ffmpeg (`-draw_mouse 0`) on Windows and Linux X11, a
/// ScreenCaptureKit recorder on macOS 15+ (`screencapture` always shows it). Not wf-recorder (Wayland).
pub fn can_hide_pointer() -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::screen_mac::available()
    }
    #[cfg(not(target_os = "macos"))]
    {
        rect_from_app()
    }
}

/// How big the big pointer is, times the usual size.
pub const BIG_POINTER_SCALE: f32 = 3.0;

/// True when the system draws the big pointer itself ([`big_pointer`]): macOS. Elsewhere the caller leaves the
/// pointer out of the video and draws a big one over the recorded area.
pub fn system_big_pointer() -> bool {
    cfg!(target_os = "macos")
}

/// macOS: draws the system pointer [`BIG_POINTER_SCALE`] times bigger (`on`), or back to the user's size. It stays
/// exactly under the mouse and the recorders capture it as drawn. False when that is not possible.
pub fn big_pointer(on: bool) -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::cursor_mac::set_big(on, BIG_POINTER_SCALE)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = on;
        false
    }
}

/// Puts the user's pointer size back if a previous run ended with the pointer big (call it at start).
pub fn restore_pointer_size() {
    #[cfg(target_os = "macos")]
    crate::cursor_mac::restore_left_over();
}

/// True when a recording can be paused and resumed here: the segments are joined with AVFoundation on macOS,
/// with ffmpeg elsewhere.
pub fn can_pause() -> bool {
    cfg!(target_os = "macos") || find_ffmpeg().is_some()
}

fn segment_path(dir: &Path, n: usize) -> PathBuf {
    dir.join(format!("part-{n}.{}", extension()))
}

impl Recording {
    /// Starts a recorder writing the next segment (`self.out`), and checks that it really started.
    fn spawn(&mut self) -> Result<(), CaptureError> {
        self.out = segment_path(self.dir.path(), self.parts.len());
        self.started = None;
        if let Some(last) = self.plan.args.last_mut() {
            *last = self.out.as_os_str().to_owned();
        }
        // X11: the grabber takes the size the window has now
        #[cfg(target_os = "linux")]
        if let Area::Window { .. } = self.area {
            let never = AtomicBool::new(false);
            if let Some(plan) = plan(self.area, &self.audio, self.pointer, &self.out, &never)? {
                self.plan = plan;
            }
        }
        // the computer's sound starts first, so that it covers the whole video
        #[cfg(any(target_os = "macos", windows))]
        {
            self.tap = None;
            if self.audio.system {
                let path = self
                    .dir
                    .path()
                    .join(format!("sound-{}.{}", self.parts.len(), tap::EXT));
                match tap::start(&path) {
                    Ok(t) => self.tap = Some(t),
                    Err(e) => eprintln!("recording: the computer's sound is not recorded: {e}"),
                }
            }
        }
        #[cfg(target_os = "macos")]
        if let Some((r, mic, device, pointer)) = self.plan.native.clone() {
            let window = match self.area {
                Area::Window { id, .. } => Some((id, self.native_size)),
                _ => None,
            };
            let screen =
                crate::screen_mac::start(r, window, mic, device.as_deref(), pointer, &self.out)
                    .map_err(|e| {
                        self.drop_tap();
                        CaptureError::Failed(format!("{}: {e}", self.plan.name))
                    })?;
            self.native_size = Some(screen.size());
            self.child = Some(Runner::Native(screen));
            return Ok(());
        }
        let log = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.err)
            .map_err(|e| CaptureError::Failed(format!("cannot create a log file: {e}")))?;
        let mut cmd = Command::new(&self.plan.exe);
        cmd.args(&self.plan.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::from(log));
        if self.logs_frames() {
            // the filter graph names the log without a folder (no escaping of a Windows path)
            let _ = std::fs::remove_file(self.dir.path().join(FRAMES_LOG));
            cmd.current_dir(self.dir.path());
        }
        no_console(&mut cmd);
        let child = cmd.spawn().map_err(|e| {
            self.drop_tap();
            if e.kind() == std::io::ErrorKind::NotFound {
                CaptureError::Unavailable(format!("{} is missing", self.plan.name))
            } else {
                CaptureError::Failed(format!("cannot start {}: {e}", self.plan.name))
            }
        })?;
        self.child = Some(Runner::Process(child));
        // A recorder that cannot record (no permission, bad area, missing encoder) exits right away.
        let t0 = Instant::now();
        while t0.elapsed() < START_CHECK {
            if self.has_exited() {
                self.drop_tap();
                return Err(self.failure("stopped as soon as it started"));
            }
            // Windows does not tell the time of the last write while the file is open
            if !cfg!(windows) {
                self.note_start();
            }
            std::thread::sleep(POLL);
        }
        Ok(())
    }

    /// Stops capturing the computer's sound and throws it away.
    fn drop_tap(&mut self) {
        #[cfg(any(target_os = "macos", windows))]
        {
            self.tap = None;
        }
    }

    /// True once the running recorder ended (on its own, it failed). False while paused.
    pub fn has_exited(&mut self) -> bool {
        self.child.as_mut().is_some_and(Runner::has_exited)
    }

    /// The window this recording follows (`None`: it records a fixed area).
    pub fn followed(&self) -> Option<u64> {
        match self.area {
            Area::Window { id, .. } => Some(id),
            _ => None,
        }
    }

    /// Follows the window ([`Recording::followed`]) to where it is `now`: call it often while recording. macOS moves
    /// the recorded part along (a hidden window leaves the video on its last picture); the other recorders do it alone.
    pub fn track(&mut self, now: &WindowNow) {
        #[cfg(target_os = "macos")]
        if let Some(Runner::Native(screen)) = &mut self.child
            && let Err(e) = screen.follow(now)
        {
            eprintln!("recording: cannot follow the window: {e}");
        }
        #[cfg(not(target_os = "macos"))]
        let _ = now;
    }

    /// True when the running segment cannot go on with the followed window as it is `now`, so that the caller pauses
    /// until the window is back and keeps one size: X11, where a segment has a fixed size and a hidden window no
    /// picture. The next segment takes the new size, fitted into the video's.
    pub fn outgrown(&self, now: &WindowNow) -> bool {
        let Some(size) = self.plan.window else {
            return false;
        };
        match now {
            WindowNow::Shown(r) => (r.w, r.h) != size,
            WindowNow::Hidden => true,
            WindowNow::Gone => false,
        }
    }

    /// Forgets a recorder that stopped as soon as it started ([`Recording::resume`] failed), to try again or to save
    /// the segments before it.
    pub fn drop_failed(&mut self) {
        if self.has_exited() {
            self.child = None;
        }
    }

    /// The grabber of a window logs its frames ([`FRAMES_LOG`]), not on macOS.
    fn logs_frames(&self) -> bool {
        cfg!(not(target_os = "macos")) && self.followed().is_some()
    }

    /// Works out when the running segment started, from the log of its frames: the last one was logged as it came. The
    /// earliest answer is the best one (a busy computer logs late).
    fn note_start(&mut self) {
        if !self.logs_frames() {
            return;
        }
        let path = self.dir.path().join(FRAMES_LOG);
        // the log first: a frame that comes in between makes the start late, never early
        let length = std::fs::read_to_string(&path)
            .ok()
            .and_then(|log| logged_time(&log));
        let last = std::fs::metadata(&path).and_then(|m| m.modified());
        let start = length
            .zip(last.ok())
            .and_then(|(length, last)| last.checked_sub(length));
        self.started = match (self.started, start) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };
    }

    /// The private folder of the segments, removed with the recording.
    pub fn folder(&self) -> &Path {
        self.dir.path()
    }

    /// Replaces every finished segment by what `f(n, segment, its start, new file)` writes. Call it while paused. All of
    /// them or none: at the first error the segments stay as they were.
    pub fn rewrite(
        &mut self,
        mut f: impl FnMut(usize, &Path, SystemTime, &Path) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut new = Vec::new();
        for (n, (part, start)) in self.parts.iter().zip(&self.starts).enumerate() {
            let start = start.ok_or("the start of a part is not known")?;
            let out = self
                .dir
                .path()
                .join(format!("part-{n}-drawn.{}", extension()));
            f(n, part, start, &out)?;
            new.push(out);
        }
        self.parts = new;
        Ok(())
    }

    /// How many segments are finished.
    pub fn segments(&self) -> usize {
        self.parts.len()
    }

    /// Windows: a window that did not change at the end gave no frame: its last picture stays on until `stopped`, so
    /// that the segment lasts as long as its sound.
    #[cfg(windows)]
    fn keep_still_end(&mut self, stopped: SystemTime) {
        if !self.logs_frames() {
            return;
        }
        let last = std::fs::metadata(self.dir.path().join(FRAMES_LOG)).and_then(|m| m.modified());
        let Some(still) = last.ok().and_then(|t| stopped.duration_since(t).ok()) else {
            return;
        };
        if still < Duration::from_millis(200) {
            return;
        }
        let longer = self
            .dir
            .path()
            .join(format!("still-{}.{}", self.parts.len(), extension()));
        let mut cmd = Command::new(&self.plan.exe);
        cmd.args(still_args(
            &self.out,
            still,
            h264_encoder(&self.plan.exe),
            &longer,
        ))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
        no_console(&mut cmd);
        if cmd.status().is_ok_and(|s| s.success()) {
            self.out = longer;
        } else {
            eprintln!("recording: cannot keep the window's last picture on");
        }
    }

    /// True while paused (no recorder runs).
    pub fn is_paused(&self) -> bool {
        self.child.is_none()
    }

    /// Ends the current segment; [`Recording::resume`] starts the next one.
    pub fn pause(&mut self) -> Result<(), CaptureError> {
        if self.child.is_some() {
            self.end_segment()?;
        }
        Ok(())
    }

    /// True while nothing was recorded yet (started paused and never resumed).
    pub fn is_empty(&self) -> bool {
        self.parts.is_empty() && self.child.is_none()
    }

    /// The sound recorded.
    pub fn audio(&self) -> Audio {
        self.audio.clone()
    }

    /// Records this sound from the next segment on: call it while paused.
    pub fn set_audio(&mut self, audio: Audio) -> Result<(), CaptureError> {
        if audio == self.audio {
            return Ok(());
        }
        match self.area {
            Area::Rect(_) | Area::Window { .. } => {
                let never = AtomicBool::new(false);
                let Some(plan) = plan(self.area, &audio, self.pointer, &self.out, &never)? else {
                    return Err(CaptureError::Failed("no recorder".into()));
                };
                self.plan = plan;
            }
            // the system picker's answer is in the plan (wf-recorder -g <geometry> …): only the audio changes
            Area::Pick(_) => {
                if let Some(geometry) = self.plan.args.get(1).and_then(|g| g.to_str()) {
                    self.plan.args = wf_recorder_args(geometry, &audio, &self.out);
                }
            }
        }
        self.audio = audio;
        Ok(())
    }

    /// True when the video shows the pointer.
    pub fn pointer(&self) -> bool {
        self.pointer
    }

    /// Shows the pointer in the video or not, from the next segment on: call it while paused. Where the pointer
    /// cannot be left out ([`can_hide_pointer`]), it stays shown.
    pub fn set_pointer(&mut self, pointer: bool) -> Result<(), CaptureError> {
        let pointer = pointer || !can_hide_pointer();
        if pointer == self.pointer {
            return Ok(());
        }
        if let Area::Rect(_) | Area::Window { .. } = self.area {
            let never = AtomicBool::new(false);
            let Some(plan) = plan(self.area, &self.audio, pointer, &self.out, &never)? else {
                return Err(CaptureError::Failed("no recorder".into()));
            };
            self.plan = plan;
            self.pointer = pointer;
        }
        Ok(())
    }

    /// Starts recording again after [`Recording::pause`].
    pub fn resume(&mut self) -> Result<(), CaptureError> {
        if self.child.is_none() {
            self.spawn()?;
        }
        Ok(())
    }

    /// Stops the running recorder, waits for its file and keeps it as a segment (with the computer's sound mixed in,
    /// when it was captured beside it).
    fn end_segment(&mut self) -> Result<(), CaptureError> {
        #[cfg(target_os = "macos")]
        if matches!(self.child, Some(Runner::Native(_))) {
            let sound = self.tap.take().map(tap::Tap::stop);
            if let Some(Runner::Native(screen)) = self.child.take() {
                screen
                    .stop()
                    .map_err(|e| CaptureError::Failed(format!("{}: {e}", self.plan.name)))?;
            }
            return self.keep_segment(sound);
        }
        let running = !self.has_exited();
        #[cfg(windows)]
        let stopped = SystemTime::now();
        if running {
            self.ask_to_stop();
        }
        // the computer's sound stops with the video: the two are lined up by their ends
        #[cfg(any(target_os = "macos", windows))]
        let sound = self.tap.take().map(tap::Tap::stop);
        if running {
            let t0 = Instant::now();
            while !self.has_exited() {
                if t0.elapsed() > STOP_TIMEOUT {
                    if let Some(c) = self.child.take() {
                        c.kill();
                    }
                    return Err(CaptureError::Failed(format!(
                        "{} did not finish the video",
                        self.plan.name
                    )));
                }
                std::thread::sleep(POLL);
            }
        }
        self.child = None;
        self.note_start();
        #[cfg(windows)]
        self.keep_still_end(stopped);
        #[cfg(any(target_os = "macos", windows))]
        return self.keep_segment(sound);
        #[cfg(not(any(target_os = "macos", windows)))]
        self.keep_segment()
    }

    /// Keeps the finished segment `self.out` (with the computer's `sound` mixed in, when it was captured beside it).
    fn keep_segment(
        &mut self,
        #[cfg(any(target_os = "macos", windows))] sound: Option<Result<tap::Taken, String>>,
    ) -> Result<(), CaptureError> {
        let size = std::fs::metadata(&self.out).map(|m| m.len()).unwrap_or(0);
        if size == 0 {
            return Err(self.failure("produced no video"));
        }
        #[cfg(any(target_os = "macos", windows))]
        let part = match sound {
            Some(Ok(sound)) => {
                let mixed = self.dir.path().join(format!(
                    "part-{}-sound.{}",
                    self.parts.len(),
                    extension()
                ));
                match tap::mix(&self.out, &sound, self.audio.mic, &mixed) {
                    Ok(()) => mixed,
                    Err(e) => {
                        eprintln!("recording: cannot mix in the computer's sound: {e}");
                        self.out.clone()
                    }
                }
            }
            Some(Err(e)) => {
                eprintln!("recording: the computer's sound was not recorded: {e}");
                self.out.clone()
            }
            None => self.out.clone(),
        };
        #[cfg(not(any(target_os = "macos", windows)))]
        let part = self.out.clone();
        self.parts.push(part);
        self.starts.push(self.started.take());
        Ok(())
    }

    /// The error to report when the recorder ended on its own.
    pub fn failure(&self, what: &str) -> CaptureError {
        let log = std::fs::read_to_string(&self.err).unwrap_or_default();
        let tail: Vec<&str> = log.lines().filter(|l| !l.trim().is_empty()).collect();
        let tail = tail[tail.len().saturating_sub(3)..].join(" / ");
        if tail.is_empty() {
            CaptureError::Failed(format!("{} {what}", self.plan.name))
        } else {
            CaptureError::Failed(format!("{} {what}: {tail}", self.plan.name))
        }
    }

    /// The part of the recorded screen that [`Recording::finish`] keeps (`None`: all of it).
    pub fn crop(&self) -> Option<Crop> {
        self.crop
    }

    /// Stops the recorder and saves the video to `dest` (its folder is created). Several segments (the recording
    /// was paused) are joined by `join(parts, dest)`. A recording of a whole screen for a region is cut down by
    /// `cut(video, dest, part)`; when that fails, the whole screen is saved rather than lost.
    pub fn finish(
        mut self,
        dest: &Path,
        join: impl FnOnce(&[PathBuf], &Path) -> Result<(), String>,
        cut: impl FnOnce(&Path, &Path, Crop) -> Result<(), String>,
    ) -> Result<(), CaptureError> {
        if self.child.is_some() {
            self.end_segment()?;
        }
        if self.parts.is_empty() {
            return Err(self.failure("produced no video"));
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(|e| {
                CaptureError::Failed(format!("cannot create {}: {e}", parent.display()))
            })?;
        }
        if let Some(crop) = self.crop {
            let whole = if self.parts.len() > 1 {
                let whole = self.dir.path().join(format!("whole.{}", extension()));
                join(&self.parts, &whole)
                    .map_err(|e| CaptureError::Failed(format!("cannot join the recording: {e}")))?;
                whole
            } else {
                self.parts[0].clone()
            };
            match cut(&whole, dest, crop) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    eprintln!(
                        "recording: cannot cut the video to the region, the whole screen is kept: {e}"
                    );
                    let _ = std::fs::remove_file(dest);
                    return save(&whole, dest);
                }
            }
        }
        if self.parts.len() > 1 {
            return join(&self.parts, dest)
                .map_err(|e| CaptureError::Failed(format!("cannot join the recording: {e}")));
        }
        save(&self.parts[0], dest)
    }

    fn ask_to_stop(&mut self) {
        let Some(Runner::Process(child)) = self.child.as_mut() else {
            return;
        };
        match self.plan.stop {
            Stop::Quit => {
                if let Some(mut stdin) = child.stdin.take() {
                    let _ = stdin.write_all(b"q");
                    let _ = stdin.flush();
                }
            }
            Stop::Interrupt => interrupt(child),
        }
    }
}

/// Moves the finished video `part` to `dest`.
fn save(part: &Path, dest: &Path) -> Result<(), CaptureError> {
    // rename fails across file systems (temp folder on another volume): copy instead
    if std::fs::rename(part, dest).is_err() {
        std::fs::copy(part, dest)
            .map_err(|e| CaptureError::Failed(format!("cannot save the video: {e}")))?;
    }
    Ok(())
}

#[cfg(unix)]
fn interrupt(child: &Child) {
    let _ = Command::new("kill")
        .arg("-INT")
        .arg(child.id().to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(not(unix))]
fn interrupt(_child: &Child) {}

#[cfg(windows)]
fn no_console(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn no_console(_cmd: &mut Command) {}

/// The recorder command line.
#[derive(Debug)]
struct Plan {
    exe: PathBuf,
    name: String,
    args: Vec<OsString>,
    stop: Stop,
    /// macOS without the pointer, or in the App Sandbox: record this screen (points) in this process, with the
    /// microphone or not (that one, else the default input), with the pointer or not.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    native: Option<(Rect, bool, Option<String>, bool)>,
    /// Linux X11: the size of the window this recorder grabs, which it cannot change ([`Recording::outgrown`]).
    window: Option<(f64, f64)>,
}

/// macOS: a picked region is recorded as the whole screen under it (the region's centre), and cut down afterwards
/// (see [`Crop`]). A region that is the whole screen, or one on no known screen, is recorded as is. Elsewhere: as is.
fn whole_screen(area: Area) -> (Area, Option<Crop>) {
    #[cfg(target_os = "macos")]
    if let Area::Rect(r) = area {
        return screen_and_crop(&crate::macos::active_displays(), r);
    }
    (area, None)
}

/// The screen of `displays` under the centre of `r` and the part of it `r` covers (`None` when that is all of it).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn screen_and_crop(displays: &[crate::util::DisplayRect], r: Rect) -> (Area, Option<Crop>) {
    let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
    let Some(d) = displays
        .iter()
        .find(|d| cx >= d.x && cx < d.x + d.w && cy >= d.y && cy < d.y + d.h)
        .filter(|d| d.w > 0.0 && d.h > 0.0)
    else {
        return (Area::Rect(r), None);
    };
    // the region inside that screen
    let x0 = r.x.max(d.x);
    let y0 = r.y.max(d.y);
    let x1 = (r.x + r.w).min(d.x + d.w);
    let y1 = (r.y + r.h).min(d.y + d.h);
    let screen = Rect {
        x: d.x,
        y: d.y,
        w: d.w,
        h: d.h,
    };
    // within a point of the whole screen: no cut
    if x0 - d.x < 1.0 && y0 - d.y < 1.0 && d.x + d.w - x1 < 1.0 && d.y + d.h - y1 < 1.0 {
        return (Area::Rect(screen), None);
    }
    let crop = Crop {
        x: (x0 - d.x) / d.w,
        y: (y0 - d.y) / d.h,
        w: (x1 - x0) / d.w,
        h: (y1 - y0) / d.h,
    };
    (Area::Rect(screen), Some(crop))
}

#[allow(unused_variables)]
fn plan(
    area: Area,
    audio: &Audio,
    pointer: bool,
    out: &Path,
    cancel: &AtomicBool,
) -> Result<Option<Plan>, CaptureError> {
    #[cfg(target_os = "macos")]
    {
        let (r, window) = match area {
            Area::Rect(r) => (r, false),
            Area::Window { rect, .. } => (rect, true),
            Area::Pick(_) => {
                return Err(CaptureError::Unavailable("pick the area first".into()));
            }
        };
        // in the App Sandbox the screencapture child process is sandboxed too and does not record: ScreenCaptureKit
        // runs in this process instead (docs/app-store.md)
        if window || !pointer || (crate::macos::sandboxed() && crate::screen_mac::available()) {
            return Ok(Some(Plan {
                exe: PathBuf::new(),
                name: "ScreenCaptureKit".into(),
                args: vec![out.as_os_str().to_owned()],
                stop: Stop::Interrupt,
                native: Some((r, audio.mic, audio.mic_device.clone(), pointer)),
                window: None,
            }));
        }
        Ok(Some(Plan {
            exe: "/usr/sbin/screencapture".into(),
            name: "screencapture".into(),
            args: screencapture_args(r, audio.mic, audio.mic_device.as_deref(), out),
            stop: Stop::Interrupt,
            native: None,
            window: None,
        }))
    }
    #[cfg(windows)]
    {
        let (r, grab) = match area {
            Area::Rect(r) => (r, Grab::Gdi),
            Area::Window { id, rect } => (rect, Grab::Gfx(id)),
            Area::Pick(_) => {
                return Err(CaptureError::Unavailable("pick the area first".into()));
            }
        };
        let exe = find_ffmpeg().ok_or_else(|| {
            CaptureError::Unavailable("screen recording needs ffmpeg on PATH".into())
        })?;
        let enc = h264_encoder(&exe);
        // the computer's sound is captured beside ffmpeg (WASAPI loopback, see `sound_win`)
        let mut sounds = Vec::new();
        if audio.mic {
            let device = audio
                .mic_device
                .clone()
                .or_else(|| dshow_audio_device(&exe));
            sounds.push(Sound::Dshow(device.ok_or_else(|| {
                CaptureError::Unavailable("no microphone found".into())
            })?));
        }
        Ok(Some(Plan {
            exe,
            name: "ffmpeg".into(),
            args: ffmpeg_args(&grab, r, enc, &sounds, pointer, out),
            stop: Stop::Quit,
            native: None,
            window: None,
        }))
    }
    #[cfg(target_os = "linux")]
    {
        match area {
            Area::Rect(r) | Area::Window { rect: r, .. } => {
                let exe = find_ffmpeg().ok_or_else(|| {
                    CaptureError::Unavailable("screen recording needs ffmpeg".into())
                })?;
                let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".into());
                let enc = h264_encoder(&exe);
                if (audio.mic || audio.system) && !pulse_available(&exe) {
                    return Err(CaptureError::Unavailable(
                        "this ffmpeg cannot record sound (no pulse input)".into(),
                    ));
                }
                let mut sounds = Vec::new();
                if audio.mic {
                    let source = audio.mic_device.as_deref().unwrap_or(PULSE_MIC);
                    sounds.push(Sound::Pulse(source.into()));
                }
                if audio.system {
                    sounds.push(Sound::Pulse(PULSE_SYSTEM.into()));
                }
                let (grab, window) = match area {
                    Area::Window { id, rect } => {
                        // a window that is hidden now is grabbed once it is back
                        let size = match crate::follow::now(id) {
                            WindowNow::Shown(now) => (now.w, now.h),
                            _ => (rect.w, rect.h),
                        };
                        (Grab::X11Window { display, id, size }, Some(size))
                    }
                    _ => (Grab::X11(display), None),
                };
                Ok(Some(Plan {
                    exe,
                    name: "ffmpeg".into(),
                    args: ffmpeg_args(&grab, r, enc, &sounds, pointer, out),
                    stop: Stop::Quit,
                    native: None,
                    window,
                }))
            }
            Area::Pick(mode) => {
                let output = mode == CaptureMode::Screen;
                let Some(geometry) = crate::linux::slurp(output, None, cancel)? else {
                    return Ok(None);
                };
                Ok(Some(Plan {
                    exe: "wf-recorder".into(),
                    name: "wf-recorder".into(),
                    args: wf_recorder_args(&geometry, audio, out),
                    stop: Stop::Interrupt,
                    native: None,
                    window: None,
                }))
            }
        }
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        Err(CaptureError::Unavailable(
            "screen recording is not available on this platform".into(),
        ))
    }
}

/// `screencapture -v` limited to `r` (points), silent; `-g` adds the default audio input, `-G <id>` that one.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn screencapture_args(r: Rect, audio: bool, device: Option<&str>, out: &Path) -> Vec<OsString> {
    let (x, y, w, h) = (
        r.x.round() as i64,
        r.y.round() as i64,
        r.w.round().max(1.0) as i64,
        r.h.round().max(1.0) as i64,
    );
    let mut a: Vec<OsString> = vec!["-v".into(), "-x".into()];
    match (audio, device) {
        (true, Some(id)) => a.extend(["-G".into(), id.into()]),
        (true, None) => a.push("-g".into()),
        (false, _) => {}
    }
    a.push("-R".into());
    a.push(format!("{x},{y},{w},{h}").into());
    a.push(out.as_os_str().to_owned());
    a
}

/// What ffmpeg grabs from (each platform uses one).
#[allow(dead_code)]
enum Grab {
    /// Windows desktop (GDI).
    Gdi,
    /// An X11 display, such as `:0`.
    X11(String),
    /// Windows: the window with this `HWND`, through Windows.Graphics.Capture (the `gfxcapture` filter).
    Gfx(u64),
    /// The X11 window `id` of `display`, `size` pixels big now.
    X11Window {
        display: String,
        id: u64,
        size: (f64, f64),
    },
}

/// The log of the frames the grabber of a window gave, in the segments' folder: it is last written when the last frame
/// comes.
const FRAMES_LOG: &str = "frames.log";

/// The filters that log each frame as it comes ([`FRAMES_LOG`]; only frames that carry metadata are printed).
const LOG_FRAMES: &str =
    "metadata=mode=add:key=sc:value=1,metadata=mode=print:file=frames.log:direct=1";

/// The time from the first to the last frame of a [`FRAMES_LOG`] (`frame:3    pts:100     pts_time:0.1`).
fn logged_time(log: &str) -> Option<Duration> {
    // the last line may be half written: only whole ones
    let whole = &log[..log.rfind('\n')?];
    let mut times = whole.lines().filter_map(|l| {
        let t = l.split("pts_time:").nth(1)?.split_whitespace().next()?;
        t.parse::<f64>().ok()
    });
    let first = times.next()?;
    let last = times.next_back().unwrap_or(first);
    Duration::try_from_secs_f64(last - first).ok()
}

/// The filter graph that grabs the window `hwnd` as a `w` x `h` picture, its title bar and borders included (a resized
/// window is fitted). `gfxcapture` only gives a frame when the window changes: each one is logged as it comes
/// ([`FRAMES_LOG`]; only frames that carry metadata are printed), then repeated to a steady rate.
fn gfx_graph(hwnd: u64, pointer: bool, w: i64, h: i64) -> String {
    let cursor = u8::from(pointer);
    format!(
        "gfxcapture=hwnd={hwnd}:capture_cursor={cursor}:capture_border=1:display_border=0:max_framerate={FPS}\
         :width={w}:height={h}:resize_mode=scale_aspect,hwdownload,format=bgra,\
         {LOG_FRAMES},\
         fps={FPS},format=yuv420p[v]"
    )
}

/// ffmpeg arguments that keep the last picture of `video` on for `still` more, the sound copied as is.
#[cfg_attr(not(windows), allow(dead_code))]
fn still_args(video: &Path, still: Duration, enc: Encoder, out: &Path) -> Vec<OsString> {
    let mut a: Vec<OsString> = ["-hide_banner", "-loglevel", "error", "-y", "-i"]
        .map(OsString::from)
        .to_vec();
    a.push(video.as_os_str().to_owned());
    a.push("-vf".into());
    a.push(
        format!(
            "tpad=stop_mode=clone:stop_duration={:.3}",
            still.as_secs_f64()
        )
        .into(),
    );
    a.extend(enc.args().iter().map(OsString::from));
    a.extend(
        [
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "copy",
            "-movflags",
            "+faststart",
        ]
        .map(OsString::from),
    );
    a.push(out.as_os_str().to_owned());
    a
}

/// True when this ffmpeg can grab one window: the `gfxcapture` filter on Windows, `x11grab -window_id` on X11 (looked
/// up once per run).
#[cfg(any(windows, target_os = "linux"))]
fn grabs_windows(ffmpeg: &Path) -> bool {
    static GRABS: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *GRABS.get_or_init(|| {
        let mut cmd = Command::new(ffmpeg);
        cmd.arg("-hide_banner");
        if cfg!(windows) {
            cmd.arg("-filters");
        } else {
            cmd.args(["-h", "demuxer=x11grab"]);
        }
        cmd.stdin(Stdio::null()).stderr(Stdio::null());
        no_console(&mut cmd);
        cmd.output()
            .is_ok_and(|o| lists_window_grab(&String::from_utf8_lossy(&o.stdout)))
    })
}

/// The `gfxcapture` filter in `ffmpeg -filters`, or the `-window_id` option in `ffmpeg -h demuxer=x11grab`.
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
fn lists_window_grab(listing: &str) -> bool {
    listing
        .split_whitespace()
        .any(|w| w == "gfxcapture" || w == "-window_id")
}

/// A sound input of ffmpeg.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
enum Sound {
    /// A PulseAudio source, by name (also served by PipeWire): [`PULSE_MIC`] or [`PULSE_SYSTEM`].
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    Pulse(String),
    /// A DirectShow audio device, by name.
    #[cfg_attr(not(windows), allow(dead_code))]
    Dshow(String),
}

/// Pixel rectangle with an even size (H.264 4:2:0 needs it), at least 2×2.
fn even_rect(r: Rect) -> (i64, i64, i64, i64) {
    let even = |v: f64| ((v.round() as i64).max(2) / 2) * 2;
    (r.x.round() as i64, r.y.round() as i64, even(r.w), even(r.h))
}

/// The video encoder ffmpeg uses, best first. Some builds lack libx264 (Fedora's `ffmpeg-free`, for patent reasons).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
enum Encoder {
    X264,
    OpenH264,
    /// MPEG-4 part 2: always built in, plays almost everywhere.
    Mpeg4,
}

impl Encoder {
    fn args(self) -> &'static [&'static str] {
        match self {
            Encoder::X264 => &["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"],
            Encoder::OpenH264 => &["-c:v", "libopenh264", "-b:v", "8M"],
            Encoder::Mpeg4 => &["-c:v", "mpeg4", "-q:v", "3"],
        }
    }
}

/// Picks the encoder from `ffmpeg -encoders` output (the encoder name is the second column).
fn pick_encoder(encoders: &str) -> Encoder {
    let has = |name: &str| {
        encoders
            .lines()
            .any(|l| l.split_whitespace().nth(1) == Some(name))
    };
    if has("libx264") {
        Encoder::X264
    } else if has("libopenh264") {
        Encoder::OpenH264
    } else {
        Encoder::Mpeg4
    }
}

#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
fn h264_encoder(ffmpeg: &Path) -> Encoder {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    no_console(&mut cmd);
    match cmd.output() {
        Ok(o) => pick_encoder(&String::from_utf8_lossy(&o.stdout)),
        Err(_) => Encoder::X264,
    }
}

#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
fn ffmpeg_args(
    grab: &Grab,
    r: Rect,
    enc: Encoder,
    sounds: &[Sound],
    pointer: bool,
    out: &Path,
) -> Vec<OsString> {
    let (x, y, w, h) = even_rect(r);
    let mouse = if pointer { "1" } else { "0" };
    let mut a: Vec<String> = vec![
        "-hide_banner".into(),
        "-nostats".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
    ];
    // a filter graph that is the picture's source is no input
    let graph = match grab {
        Grab::Gfx(hwnd) => Some(gfx_graph(*hwnd, pointer, w, h)),
        _ => None,
    };
    if !sounds.is_empty() && graph.is_none() {
        // the grabber and the audio devices fill their queues at their own pace
        a.extend(["-thread_queue_size", "512"].map(String::from));
    }
    match grab {
        Grab::Gdi => a.extend([
            "-f".into(),
            "gdigrab".into(),
            "-framerate".into(),
            FPS.to_string(),
            "-draw_mouse".into(),
            mouse.into(),
            "-offset_x".into(),
            x.to_string(),
            "-offset_y".into(),
            y.to_string(),
            "-video_size".into(),
            format!("{w}x{h}"),
            "-i".into(),
            "desktop".into(),
        ]),
        Grab::X11(display) => a.extend([
            "-f".into(),
            "x11grab".into(),
            "-framerate".into(),
            FPS.to_string(),
            "-draw_mouse".into(),
            mouse.into(),
            "-video_size".into(),
            format!("{w}x{h}"),
            "-i".into(),
            format!("{display}+{x},{y}"),
        ]),
        Grab::X11Window { display, id, .. } => a.extend([
            "-f".into(),
            "x11grab".into(),
            "-framerate".into(),
            FPS.to_string(),
            "-draw_mouse".into(),
            mouse.into(),
            "-window_id".into(),
            format!("0x{id:x}"),
            "-i".into(),
            display.clone(),
        ]),
        Grab::Gfx(_) => {}
    }
    for sound in sounds {
        a.extend(["-thread_queue_size", "512"].map(String::from));
        match sound {
            Sound::Pulse(source) => {
                a.extend(["-f".into(), "pulse".into(), "-i".into(), source.clone()])
            }
            Sound::Dshow(name) => a.extend([
                "-f".into(),
                "dshow".into(),
                "-i".into(),
                format!("audio={name}"),
            ]),
        }
    }
    // the first sound's input number, and where the picture comes from
    let (first, video) = if graph.is_some() {
        (0, "[v]")
    } else {
        (1, "0:v:0")
    };
    let (mix, sound) = match sounds.len() {
        0 => (None, None),
        1 => (None, Some(format!("{first}:a:0"))),
        // several sounds (microphone and computer) are mixed into one track, at full volume each
        n => {
            let inputs: String = (first..first + n).map(|i| format!("[{i}:a]")).collect();
            (
                Some(format!(
                    "{inputs}amix=inputs={n}:duration=longest:normalize=0[a]"
                )),
                Some("[a]".to_string()),
            )
        }
    };
    let graphs: Vec<String> = graph.into_iter().chain(mix).collect();
    let mapped = !graphs.is_empty() || sound.is_some();
    if !graphs.is_empty() {
        a.extend(["-filter_complex".into(), graphs.join(";")]);
    }
    if mapped {
        a.extend(["-map".into(), video.into()]);
    }
    if let Some(sound) = sound {
        a.extend(["-map".into(), sound]);
    }
    if let Grab::X11Window { size, .. } = grab {
        a.extend([
            "-vf".into(),
            format!("{LOG_FRAMES},{}", fit_window(*size, (w, h))),
        ]);
    }
    if !sounds.is_empty() {
        a.extend(["-c:a", "aac", "-b:a", "160k"].map(String::from));
    }
    a.extend(enc.args().iter().map(|s| s.to_string()));
    a.extend(["-pix_fmt", "yuv420p", "-movflags", "+faststart"].map(String::from));
    let mut a: Vec<OsString> = a.into_iter().map(OsString::from).collect();
    a.push(out.as_os_str().to_owned());
    a
}

/// The filter that makes a picture of an X11 window of `size` one of `out` pixels (even): cut by the odd pixel, or, once
/// the window was resized, fitted with black bars.
fn fit_window(size: (f64, f64), out: (i64, i64)) -> String {
    let (w, h) = out;
    let odd = |a: f64, b: i64| (0..=1).contains(&(a.round() as i64 - b));
    if odd(size.0, w) && odd(size.1, h) {
        format!("crop={w}:{h}:0:0")
    } else {
        format!(
            "scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1"
        )
    }
}

/// wf-recorder takes one sound source: the computer's sound (the monitor of the default output) when asked, else
/// the microphone (the picked source, else the default one).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn wf_recorder_args(geometry: &str, audio: &Audio, out: &Path) -> Vec<OsString> {
    let mut a: Vec<OsString> = vec!["-g".into(), geometry.into()];
    if audio.system {
        a.push(format!("--audio={PULSE_SYSTEM}").into());
    } else if audio.mic {
        match &audio.mic_device {
            Some(source) => a.push(format!("--audio={source}").into()),
            None => a.push("-a".into()),
        }
    }
    // no -c: wf-recorder's default codec, which the distribution builds to match its ffmpeg
    a.extend(["-x", "yuv420p", "-f"].map(OsString::from));
    a.push(out.as_os_str().to_owned());
    a
}

/// True when `ffmpeg -devices` output lists the input device `name` (second column of its lines).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn lists_device(devices: &str, name: &str) -> bool {
    devices
        .lines()
        .any(|l| l.split_whitespace().nth(1) == Some(name))
}

/// First audio device in the stderr of `ffmpeg -list_devices true -f dshow -i dummy` (see [`parse_dshow_audios`]).
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn parse_dshow_audio(listing: &str) -> Option<String> {
    parse_dshow_audios(listing).into_iter().next()
}

/// The audio devices in the stderr of `ffmpeg -list_devices true -f dshow -i dummy`, in order. Recent builds tag
/// each line (`"Microphone (USB)" (audio)`, followed by an `Alternative name` line); older ones list the names under
/// a `DirectShow audio devices` heading.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn parse_dshow_audios(listing: &str) -> Vec<String> {
    let quoted = |l: &str| {
        let (a, b) = (l.find('"')?, l.rfind('"')?);
        (b > a + 1).then(|| l[a + 1..b].to_string())
    };
    let mut in_audio = false;
    let (mut tagged, mut old_style) = (Vec::new(), Vec::new());
    for l in listing.lines() {
        if l.contains("Alternative name") {
            continue;
        }
        if l.contains("(audio")
            && let Some(n) = quoted(l)
        {
            tagged.push(n);
            continue;
        }
        if l.contains("DirectShow audio devices") {
            in_audio = true;
        } else if l.contains("DirectShow video devices") {
            in_audio = false;
        } else if in_audio
            && !l.contains("(video)")
            && let Some(n) = quoted(l)
        {
            old_style.push(n);
        }
    }
    if tagged.is_empty() { old_style } else { tagged }
}

/// The microphones of `pactl list sources` (run in the C locale): the sources that are not the monitor of an
/// output, by name, described.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn parse_pactl_sources(listing: &str) -> Vec<AudioInput> {
    let mut found = Vec::new();
    let mut cur: Option<(String, String, bool)> = None;
    let mut flush = |cur: &mut Option<(String, String, bool)>| {
        if let Some((id, name, monitor)) = cur.take()
            && !id.is_empty()
            && !monitor
        {
            let name = if name.is_empty() { id.clone() } else { name };
            found.push(AudioInput { id, name });
        }
    };
    for l in listing.lines() {
        if l.starts_with("Source #") {
            flush(&mut cur);
            cur = Some((String::new(), String::new(), false));
            continue;
        }
        let Some((id, name, monitor)) = cur.as_mut() else {
            continue;
        };
        let l = l.trim();
        if let Some(v) = l.strip_prefix("Name:") {
            *id = v.trim().to_string();
            *monitor |= id.ends_with(".monitor");
        } else if let Some(v) = l.strip_prefix("Description:") {
            *name = v.trim().to_string();
        } else if let Some(v) = l.strip_prefix("Monitor of Sink:") {
            *monitor |= v.trim() != "n/a";
        }
    }
    flush(&mut cur);
    found
}

/// A microphone a recording can take ([`Audio::mic_device`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AudioInput {
    /// What [`Audio::mic_device`] takes: macOS the capture device's unique ID, Windows the DirectShow name, Linux the
    /// PulseAudio source name.
    pub id: String,
    /// The name shown to the user.
    pub name: String,
}

/// The microphones connected now (the default input is not repeated: `None` stands for it). Slow on Windows (it
/// runs ffmpeg): call it off the main thread.
pub fn audio_inputs() -> Vec<AudioInput> {
    #[cfg(target_os = "macos")]
    {
        crate::sound_mac::audio_inputs()
    }
    #[cfg(windows)]
    {
        let Some(ffmpeg) = find_ffmpeg() else {
            return Vec::new();
        };
        let mut cmd = Command::new(ffmpeg);
        cmd.args([
            "-hide_banner",
            "-list_devices",
            "true",
            "-f",
            "dshow",
            "-i",
            "dummy",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null());
        no_console(&mut cmd);
        cmd.output()
            .map(|o| parse_dshow_audios(&String::from_utf8_lossy(&o.stderr)))
            .unwrap_or_default()
            .into_iter()
            .map(|n| AudioInput {
                id: n.clone(),
                name: n,
            })
            .collect()
    }
    #[cfg(target_os = "linux")]
    {
        let mut cmd = Command::new("pactl");
        cmd.args(["list", "sources"])
            .env("LC_ALL", "C")
            .stdin(Stdio::null())
            .stderr(Stdio::null());
        cmd.output()
            .map(|o| parse_pactl_sources(&String::from_utf8_lossy(&o.stdout)))
            .unwrap_or_default()
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        Vec::new()
    }
}

/// The first DirectShow audio device (ffmpeg lists them on stderr), looked up once per run.
#[cfg(windows)]
fn dshow_audio_device(ffmpeg: &Path) -> Option<String> {
    // only a found device is kept: a microphone plugged in later is found next time
    static DEVICE: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    if let Some(d) = DEVICE.get() {
        return Some(d.clone());
    }
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-hide_banner",
        "-list_devices",
        "true",
        "-f",
        "dshow",
        "-i",
        "dummy",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::null());
    no_console(&mut cmd);
    let out = cmd.output().ok()?;
    let found = parse_dshow_audio(&String::from_utf8_lossy(&out.stderr))?;
    let _ = DEVICE.set(found.clone());
    Some(found)
}

/// True when this ffmpeg can read from PulseAudio (looked up once per run).
#[cfg(target_os = "linux")]
fn pulse_available(ffmpeg: &Path) -> bool {
    static PULSE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *PULSE.get_or_init(|| {
        let mut cmd = Command::new(ffmpeg);
        cmd.args(["-hide_banner", "-devices"])
            .stdin(Stdio::null())
            .stderr(Stdio::null());
        no_console(&mut cmd);
        cmd.output()
            .is_ok_and(|o| lists_device(&String::from_utf8_lossy(&o.stdout), "pulse"))
    })
}

/// True when the microphone can be recorded here (macOS: the default input; Linux X11: ffmpeg with a pulse
/// input; Wayland: wf-recorder; Windows: a DirectShow audio device). Cheap: the lookups are cached.
pub(crate) fn audio_available() -> bool {
    #[cfg(target_os = "macos")]
    {
        true
    }
    #[cfg(windows)]
    {
        find_ffmpeg().is_some_and(|f| dshow_audio_device(&f).is_some())
    }
    #[cfg(target_os = "linux")]
    {
        if crate::linux::session() == crate::linux::Session::Wayland {
            which("wf-recorder").is_some()
        } else {
            find_ffmpeg().is_some_and(|f| pulse_available(&f))
        }
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        false
    }
}

/// True when the computer's own sound can be recorded here (macOS 13+: ScreenCaptureKit; Windows: ffmpeg mixes the
/// WASAPI loopback capture in; Linux X11: ffmpeg with a pulse input; Wayland: wf-recorder). Cheap.
pub(crate) fn system_audio_available() -> bool {
    #[cfg(target_os = "macos")]
    {
        tap::available()
    }
    #[cfg(windows)]
    {
        find_ffmpeg().is_some()
    }
    #[cfg(target_os = "linux")]
    {
        audio_available()
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        false
    }
}

/// ffmpeg arguments that mix the computer's sound (`sound`: raw samples of `format`, see [`RawFormat`]) into `video`
/// and write `out`, the video copied as is. The two are lined up by their ends: `offset` = sound length − video
/// length (seconds); the sound's extra start is cut, or a late sound is delayed. `mic`: the video has a microphone
/// track, mixed with the computer's sound at full volume each.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn mix_args(
    video: &Path,
    sound: &Path,
    format: RawFormat,
    offset: f64,
    mic: bool,
    out: &Path,
) -> Vec<OsString> {
    let line_up = if offset >= 0.0 {
        format!("atrim=start={offset:.3},asetpts=PTS-STARTPTS")
    } else {
        format!("adelay={}:all=1", (-offset * 1000.0).round() as i64)
    };
    let filter = if mic {
        format!("[1:a]{line_up}[s];[0:a][s]amix=inputs=2:duration=first:normalize=0[a]")
    } else {
        format!("[1:a]{line_up},apad[a]")
    };
    let mut a: Vec<OsString> = ["-hide_banner", "-loglevel", "error", "-y", "-i"]
        .map(OsString::from)
        .to_vec();
    a.push(video.as_os_str().to_owned());
    a.extend(
        [
            "-f".to_string(),
            format.sample.to_string(),
            "-ar".into(),
            format.rate.to_string(),
            "-ac".into(),
            format.channels.to_string(),
            "-i".into(),
        ]
        .map(OsString::from),
    );
    a.push(sound.as_os_str().to_owned());
    a.extend(
        [
            "-filter_complex",
            &filter,
            "-map",
            "0:v:0",
            "-map",
            "[a]",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            // the padded sound ends with the video
            "-shortest",
            "-movflags",
            "+faststart",
        ]
        .map(OsString::from),
    );
    a.push(out.as_os_str().to_owned());
    a
}

/// Raw samples as ffmpeg reads them (`-f <sample> -ar <rate> -ac <channels>`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) struct RawFormat {
    /// ffmpeg's name of the sample format: `f32le`, `s16le`, `s24le` or `s32le`.
    pub sample: &'static str,
    pub rate: u32,
    pub channels: u16,
}

/// The length of the media in ffmpeg's log (`Duration: 00:01:02.50`), in seconds.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn parse_duration(log: &str) -> Option<f64> {
    let rest = &log[log.find("Duration: ")? + "Duration: ".len()..];
    let hms = rest.split([',', '\n']).next()?.trim();
    let mut secs = 0.0;
    for part in hms.split(':') {
        secs = secs * 60.0 + part.parse::<f64>().ok()?;
    }
    Some(secs)
}

/// Mixes the computer's sound into a segment with ffmpeg (Windows).
#[cfg(windows)]
pub(crate) fn ffmpeg_mix(
    video: &Path,
    sound: &Path,
    format: RawFormat,
    sound_secs: f64,
    mic: bool,
    out: &Path,
) -> Result<(), String> {
    let exe = find_ffmpeg().ok_or("ffmpeg is missing")?;
    let mut probe = Command::new(&exe);
    probe
        .args(["-hide_banner", "-i"])
        .arg(video)
        .stdin(Stdio::null())
        .stdout(Stdio::null());
    no_console(&mut probe);
    let log = probe.output().map_err(|e| e.to_string())?;
    let video_secs = parse_duration(&String::from_utf8_lossy(&log.stderr))
        .ok_or("cannot read the video's length")?;
    let mut cmd = Command::new(&exe);
    cmd.args(mix_args(
        video,
        sound,
        format,
        sound_secs - video_secs,
        mic,
        out,
    ))
    .stdin(Stdio::null())
    .stdout(Stdio::null());
    no_console(&mut cmd);
    let done = cmd.output().map_err(|e| e.to_string())?;
    if done.status.success() {
        Ok(())
    } else {
        let _ = std::fs::remove_file(out);
        Err(String::from_utf8_lossy(&done.stderr).trim().to_string())
    }
}

/// The tool on `PATH`, if any.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn which_tool(exe: &str) -> Option<PathBuf> {
    which(exe)
}

/// Full path of an executable on `PATH`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn which(exe: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|d| d.join(exe))
        .find(|p| p.is_file())
}

/// ffmpeg on `PATH`, in the usual package manager folders (apps started from the Dock or Start menu get a short
/// PATH), or where winget puts it (a PATH change made by winget only reaches processes started after it).
/// Keep in sync with `sc_engine::find_ffmpeg`.
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
pub fn find_ffmpeg() -> Option<PathBuf> {
    let exe = if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].map(PathBuf::from));
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        dirs.extend(winget_dirs(&local));
    }
    dirs.into_iter().map(|d| d.join(exe)).find(|p| p.is_file())
}

/// Where winget puts ffmpeg under `%LOCALAPPDATA%`: the `Links` folder, and the package's own
/// `Packages/Gyan.FFmpeg_<source>/ffmpeg-<version>-full_build/bin` folder.
fn winget_dirs(local_app_data: &Path) -> Vec<PathBuf> {
    let winget = local_app_data.join("Microsoft").join("WinGet");
    let mut dirs = vec![winget.join("Links")];
    if let Ok(pkgs) = std::fs::read_dir(winget.join("Packages")) {
        for pkg in pkgs.flatten() {
            if !pkg.file_name().to_string_lossy().starts_with(WINGET_FFMPEG) {
                continue;
            }
            if let Ok(builds) = std::fs::read_dir(pkg.path()) {
                dirs.extend(builds.flatten().map(|b| b.path().join("bin")));
            }
        }
    }
    dirs
}

/// winget package that provides ffmpeg on Windows.
pub const WINGET_FFMPEG: &str = "Gyan.FFmpeg";
/// Where to download ffmpeg by hand.
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
const FFMPEG_DOWNLOAD: &str = "https://ffmpeg.org/download.html";

/// What is missing for screen recording here, and how to install it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    /// Missing executables (empty: nothing to install).
    pub missing: Vec<String>,
    /// A shell command that installs them, when the package manager is known.
    pub command: Option<String>,
    /// [`install_tools`] can install them itself (Windows, with winget).
    pub can_install: bool,
    /// A web page to download them by hand.
    pub download_url: Option<String>,
    /// The desktop does not let apps capture the screen (a Wayland compositor without a screen capture protocol):
    /// nothing to install helps.
    pub blocked: bool,
}

/// Linux package managers, by executable, in order of preference.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) const MANAGERS: [&str; 4] = ["apt", "dnf", "pacman", "zypper"];

/// The install command for `packages` with `manager`. Fedora names its ffmpeg build `ffmpeg-free`; Debian and Ubuntu
/// name KDE's screenshot tool `kde-spectacle`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn install_command(manager: &str, packages: &[&str]) -> Option<String> {
    let pkgs: Vec<&str> = packages
        .iter()
        .map(|&p| match (manager, p) {
            ("dnf", "ffmpeg") => "ffmpeg-free",
            ("apt", "spectacle") => "kde-spectacle",
            _ => p,
        })
        .collect();
    let verb = match manager {
        "apt" | "dnf" | "zypper" => "install",
        "pacman" => "-S",
        _ => return None,
    };
    Some(format!("sudo {manager} {verb} {}", pkgs.join(" ")))
}

/// What to install so that screen recording works on this machine.
// On macOS no branch returns early, so `none` is bound and returned at once.
#[allow(clippy::let_and_return)]
pub fn setup() -> Setup {
    let none = Setup {
        missing: Vec::new(),
        command: None,
        can_install: false,
        download_url: None,
        blocked: false,
    };
    #[cfg(windows)]
    {
        if find_ffmpeg().is_some() {
            return none;
        }
        return Setup {
            missing: vec!["ffmpeg".into()],
            command: Some(format!("winget install --id {WINGET_FFMPEG} -e")),
            can_install: which("winget.exe").is_some(),
            download_url: Some(FFMPEG_DOWNLOAD.into()),
            blocked: false,
        };
    }
    #[cfg(target_os = "linux")]
    {
        let wayland = crate::linux::session() == crate::linux::Session::Wayland;
        // wf-recorder needs the compositor's screen capture protocol: without it, nothing to install helps
        if wayland && !crate::wayland::screen_capture() {
            return Setup {
                blocked: true,
                ..none.clone()
            };
        }
        let needed: &[&str] = if wayland {
            &["wf-recorder", "slurp"]
        } else {
            &["ffmpeg"]
        };
        let missing: Vec<&str> = needed
            .iter()
            .copied()
            .filter(|&e| {
                if e == "ffmpeg" {
                    find_ffmpeg().is_none()
                } else {
                    which(e).is_none()
                }
            })
            .collect();
        if missing.is_empty() {
            return none;
        }
        let manager = MANAGERS.into_iter().find(|m| which(m).is_some());
        return Setup {
            command: manager.and_then(|m| install_command(m, &missing)),
            can_install: false,
            download_url: Some(
                if wayland {
                    "https://github.com/ammen99/wf-recorder"
                } else {
                    FFMPEG_DOWNLOAD
                }
                .into(),
            ),
            missing: missing.into_iter().map(String::from).collect(),
            blocked: false,
        };
    }
    #[allow(unreachable_code)]
    none
}

/// Installs the missing tools (Windows: `winget install Gyan.FFmpeg`, no console window). Blocks until done;
/// polls `cancel`. Elsewhere: [`CaptureError::Unavailable`].
pub fn install_tools(cancel: &AtomicBool) -> Result<(), CaptureError> {
    #[cfg(windows)]
    {
        let dir = tempfile::Builder::new()
            .prefix("sc-install-")
            .tempdir()
            .map_err(|e| CaptureError::Failed(format!("cannot create a temporary folder: {e}")))?;
        let log_path = dir.path().join("winget.log");
        let log = std::fs::File::create(&log_path)
            .map_err(|e| CaptureError::Failed(format!("cannot create a log file: {e}")))?;
        let log2 = log
            .try_clone()
            .map_err(|e| CaptureError::Failed(e.to_string()))?;
        let mut cmd = Command::new("winget");
        cmd.args([
            "install",
            "--id",
            WINGET_FFMPEG,
            "-e",
            "--accept-source-agreements",
            "--accept-package-agreements",
            "--disable-interactivity",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log2));
        no_console(&mut cmd);
        let mut child = cmd.spawn().map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                CaptureError::Unavailable("winget is missing".into())
            } else {
                CaptureError::Failed(format!("cannot start winget: {e}"))
            }
        })?;
        let ok = crate::util::wait_child(&mut child, cancel, POLL)?;
        // winget also fails when the package is already there: what counts is finding ffmpeg now
        if ok || find_ffmpeg().is_some() {
            return Ok(());
        }
        let log = std::fs::read_to_string(&log_path).unwrap_or_default();
        let tail: Vec<&str> = log.lines().map(str::trim).filter(|l| l.len() > 3).collect();
        return Err(CaptureError::Failed(format!(
            "winget could not install ffmpeg: {}",
            tail[tail.len().saturating_sub(2)..].join(" / ")
        )));
    }
    #[allow(unreachable_code)]
    {
        let _ = cancel;
        Err(CaptureError::Unavailable(
            "install the tools with your package manager".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: Vec<OsString>) -> Vec<String> {
        v.iter().map(|o| o.to_string_lossy().into_owned()).collect()
    }

    const R: Rect = Rect {
        x: 10.4,
        y: 20.0,
        w: 301.0,
        h: 199.6,
    };

    #[test]
    fn sizes_are_even() {
        assert_eq!(even_rect(R), (10, 20, 300, 200));
        let tiny = Rect {
            x: 0.0,
            y: 0.0,
            w: 0.0,
            h: 1.0,
        };
        assert_eq!(even_rect(tiny), (0, 0, 2, 2));
    }

    #[test]
    fn a_region_records_its_whole_screen_then_is_cut() {
        use crate::util::DisplayRect;
        let main = DisplayRect {
            x: 0.0,
            y: 0.0,
            w: 1440.0,
            h: 900.0,
        };
        let right = DisplayRect {
            x: 1440.0,
            y: -100.0,
            w: 1920.0,
            h: 1080.0,
        };
        let screens = [main, right];
        let rect = |x, y, w, h| Rect { x, y, w, h };
        // a region of the second screen: that screen, the region as fractions of it
        let (area, crop) = screen_and_crop(&screens, rect(1920.0, 170.0, 960.0, 540.0));
        assert_eq!(area, Area::Rect(rect(1440.0, -100.0, 1920.0, 1080.0)));
        assert_eq!(
            crop,
            Some(Crop {
                x: 0.25,
                y: 0.25,
                w: 0.5,
                h: 0.5
            })
        );
        // the whole screen (give or take a point): no cut
        let (area, crop) = screen_and_crop(&screens, rect(0.4, 0.0, 1440.0, 899.6));
        assert_eq!(area, Area::Rect(rect(0.0, 0.0, 1440.0, 900.0)));
        assert_eq!(crop, None);
        // a region over two screens: the one under its centre, the region clipped to it
        let (area, crop) = screen_and_crop(&screens, rect(1340.0, 0.0, 400.0, 450.0));
        assert_eq!(area, Area::Rect(rect(1440.0, -100.0, 1920.0, 1080.0)));
        let c = crop.unwrap();
        assert!((c.x - 0.0).abs() < 1e-9 && (c.w - 300.0 / 1920.0).abs() < 1e-9);
        assert!((c.y - 100.0 / 1080.0).abs() < 1e-9 && (c.h - 450.0 / 1080.0).abs() < 1e-9);
        // on no known screen: recorded as is
        let off = rect(-5000.0, 0.0, 100.0, 100.0);
        assert_eq!(screen_and_crop(&screens, off), (Area::Rect(off), None));
    }

    #[test]
    fn screencapture_records_the_rect() {
        assert_eq!(
            s(screencapture_args(
                R,
                false,
                Some("Mic"),
                Path::new("/t/r.mov")
            )),
            ["-v", "-x", "-R", "10,20,301,200", "/t/r.mov"]
        );
        assert_eq!(
            s(screencapture_args(R, true, None, Path::new("/t/r.mov"))),
            ["-v", "-x", "-g", "-R", "10,20,301,200", "/t/r.mov"]
        );
        assert_eq!(
            s(screencapture_args(
                R,
                true,
                Some("BuiltInMicrophoneDevice"),
                Path::new("/t/r.mov")
            )),
            [
                "-v",
                "-x",
                "-G",
                "BuiltInMicrophoneDevice",
                "-R",
                "10,20,301,200",
                "/t/r.mov"
            ]
        );
    }

    #[test]
    fn ffmpeg_x11_and_gdi() {
        let x11 = s(ffmpeg_args(
            &Grab::X11(":1".into()),
            R,
            Encoder::X264,
            &[],
            true,
            Path::new("/t/r.mp4"),
        ));
        let i = x11.iter().position(|a| a == "-i").unwrap();
        assert_eq!(x11[i + 1], ":1+10,20");
        assert!(x11.contains(&"300x200".to_string()));
        assert!(x11.contains(&"x11grab".to_string()));
        assert_eq!(x11.last().unwrap(), "/t/r.mp4");
        let gdi = s(ffmpeg_args(
            &Grab::Gdi,
            R,
            Encoder::OpenH264,
            &[],
            true,
            Path::new("r.mp4"),
        ));
        assert!(gdi.contains(&"libopenh264".to_string()));
        assert!(!gdi.contains(&"-crf".to_string()));
        let i = gdi.iter().position(|a| a == "-offset_x").unwrap();
        assert_eq!(gdi[i + 1], "10");
        assert!(gdi.contains(&"desktop".to_string()));
        assert!(gdi.contains(&"yuv420p".to_string()));
        assert!(!x11.contains(&"-c:a".to_string()));
    }

    fn after<'a>(a: &'a [String], option: &str) -> &'a str {
        &a[a.iter().position(|x| x == option).unwrap() + 1]
    }

    #[test]
    fn ffmpeg_grabs_one_x11_window() {
        let args = |size, sounds: &[Sound]| {
            let grab = Grab::X11Window {
                display: ":1".into(),
                id: 0x2200007,
                size,
            };
            s(ffmpeg_args(
                &grab,
                R,
                Encoder::X264,
                sounds,
                false,
                Path::new("r.mp4"),
            ))
        };
        // R is 301 x 200: the video loses the odd pixel
        let a = args((301.0, 200.0), &[]);
        assert_eq!(after(&a, "-window_id"), "0x2200007");
        assert_eq!(after(&a, "-i"), ":1");
        assert_eq!(after(&a, "-draw_mouse"), "0");
        assert_eq!(after(&a, "-vf"), format!("{LOG_FRAMES},crop=300:200:0:0"));
        assert!(!a.contains(&"-video_size".to_string()));
        // resized since: the video keeps its size
        let a = args((500.0, 100.0), &[Sound::Pulse("default".into())]);
        assert!(
            after(&a, "-vf").contains(",scale=300:200:force_original_aspect_ratio=decrease,pad=")
        );
        assert_eq!(after(&a, "-map"), "0:v:0");
        assert!(a.contains(&"1:a:0".to_string()));
    }

    #[test]
    fn ffmpeg_grabs_one_windows_window() {
        let args = |pointer, sounds: &[Sound]| {
            s(ffmpeg_args(
                &Grab::Gfx(66),
                R,
                Encoder::X264,
                sounds,
                pointer,
                Path::new("r.mp4"),
            ))
        };
        let a = args(true, &[]);
        let graph = after(&a, "-filter_complex");
        assert!(graph.starts_with(
            "gfxcapture=hwnd=66:capture_cursor=1:capture_border=1:display_border=0:max_framerate=30:width=300:height=200:\
             resize_mode=scale_aspect,hwdownload,format=bgra,"
        ));
        assert!(graph.ends_with(",fps=30,format=yuv420p[v]"));
        assert_eq!(after(&a, "-map"), "[v]");
        assert!(!a.contains(&"-i".to_string()));
        // the microphone is the first input: the picture is none
        let a = args(false, &[Sound::Dshow("Mic".into())]);
        assert!(after(&a, "-filter_complex").contains("capture_cursor=0"));
        assert_eq!(after(&a, "-i"), "audio=Mic");
        assert!(a.contains(&"0:a:0".to_string()) && !a.contains(&"1:a:0".to_string()));
        assert_eq!(
            a.iter().filter(|x| *x == "-thread_queue_size").count(),
            1,
            "{a:?}"
        );
        // two sounds are mixed in the same graph
        let two = [Sound::Dshow("A".into()), Sound::Dshow("B".into())];
        let a = args(true, &two);
        assert!(after(&a, "-filter_complex").contains("[v];[0:a][1:a]amix=inputs=2"));
    }

    #[test]
    fn the_log_of_frames_tells_how_long_they_took() {
        assert!(LOG_FRAMES.contains(FRAMES_LOG));
        let log =
            "frame:0    pts:7200    pts_time:4\nsc=1\nframe:1    pts:9000    pts_time:5.5\nsc=1\n";
        assert_eq!(logged_time(log), Some(Duration::from_millis(1500)));
        // a line being written does not count
        let half = format!("{log}frame:2    pts:9000    pts_time:6");
        assert_eq!(logged_time(&half), Some(Duration::from_millis(1500)));
        let one = "frame:0    pts:7200    pts_time:4\n";
        assert_eq!(logged_time(one), Some(Duration::ZERO));
        assert_eq!(logged_time(""), None);
        assert_eq!(logged_time("sc=1\n"), None);
    }

    #[test]
    fn window_grabbers_are_found_in_the_listings() {
        assert!(lists_window_grab(
            " ... gfxcapture        |->V       Capture graphics/screen content as a video source\n"
        ));
        assert!(lists_window_grab(
            "  -window_id         <int>        .D......... Window to capture."
        ));
        assert!(!lists_window_grab(
            " ... ddagrab           |->V       Grab Windows Desktop images using Desktop Duplication API\n"
        ));
    }

    #[test]
    fn a_window_on_no_screen_needs_no_cut() {
        let w = Area::Window { id: 7, rect: R };
        assert_eq!(whole_screen(w), (w, None));
    }

    /// The still end of a window's video, made with ffmpeg when it is installed (skipped otherwise).
    #[cfg(target_os = "linux")]
    #[test]
    fn the_last_picture_stays_on() {
        let Some(ffmpeg) = find_ffmpeg() else { return };
        let enc = h264_encoder(&ffmpeg);
        let dir = tempfile::tempdir().unwrap();
        let (short, long) = (dir.path().join("a.mp4"), dir.path().join("b.mp4"));
        let source = "color=red:s=64x48:r=30:d=0.5";
        let made = Command::new(&ffmpeg)
            .args(["-v", "error", "-f", "lavfi", "-i", source])
            .args(enc.args())
            .args(["-pix_fmt", "yuv420p"])
            .arg(&short)
            .status()
            .unwrap();
        assert!(made.success());
        let still = Duration::from_millis(1500);
        let done = Command::new(&ffmpeg)
            .args(still_args(&short, still, enc, &long))
            .status()
            .unwrap();
        assert!(done.success());
        let log = Command::new(&ffmpeg).arg("-i").arg(&long).output().unwrap();
        let secs = parse_duration(&String::from_utf8_lossy(&log.stderr)).unwrap();
        assert!((secs - 2.0).abs() < 0.1, "{secs}");
    }

    /// Follows an `xterm` that moves, is covered, resized, minimized and closed. Needs a composited X11 session with
    /// `xterm` and `xdotool`: `cargo test -p sc-capture follows_an_x11_window -- --ignored`.
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore]
    fn follows_an_x11_window() {
        use crate::follow::now;
        let term = |name: &str, color: &str, at: &str| {
            let child = Command::new("xterm")
                .args(["-name", name, "-bg", color, "-geometry", at])
                .args(["-e", "sleep", "60"])
                .spawn()
                .unwrap();
            std::thread::sleep(Duration::from_millis(1000));
            child
        };
        let xdo = |args: &[&str]| {
            let o = Command::new("xdotool").args(args).output().unwrap();
            std::thread::sleep(Duration::from_millis(400));
            String::from_utf8_lossy(&o.stdout).trim().to_string()
        };
        assert!(follows_windows());
        let mut target = term("followed", "red", "40x15+100+100");
        let id = xdo(&["search", "--classname", "^followed$"]);
        let win: u64 = id.lines().last().unwrap().parse().unwrap();
        let id = win.to_string();
        let WindowNow::Shown(rect) = now(win) else {
            panic!("not shown")
        };
        assert!(
            crate::window_list::list()
                .iter()
                .any(|w| w.id == win && w.rect == rect),
            "the list and the follower disagree"
        );
        let never = AtomicBool::new(false);
        let area = Area::Window { id: win, rect };
        let mut rec = start(area, Audio::default(), false, false, &never)
            .unwrap()
            .unwrap();
        assert_eq!(rec.followed(), Some(win));
        xdo(&["windowmove", &id, "500", "300"]);
        let mut cover = term("cover", "blue", "80x30+400+200");
        assert!(!rec.outgrown(&now(win)) && !rec.has_exited());
        // half outside the screen
        xdo(&["windowmove", "--", &id, "-60", "-30"]);
        assert!(!rec.has_exited());
        // resized: a new segment, at the video's size
        xdo(&["windowsize", &id, "400", "120"]);
        assert!(rec.outgrown(&now(win)));
        rec.pause().unwrap();
        rec.resume().unwrap();
        assert!(!rec.outgrown(&now(win)));
        std::thread::sleep(Duration::from_millis(500));
        // minimized, then closed
        xdo(&["windowminimize", &id]);
        assert_eq!(now(win), WindowNow::Hidden);
        assert!(rec.outgrown(&now(win)));
        rec.pause().unwrap();
        let _ = target.kill();
        let _ = target.wait();
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(now(win), WindowNow::Gone);
        let _ = cover.kill();
        let _ = cover.wait();

        assert_eq!(rec.parts.len(), 2);
        // each part knows when it started: they do not overlap, and are about as long as the time between
        let at: Vec<SystemTime> = rec.starts.iter().map(|s| s.unwrap()).collect();
        let apart = at[1].duration_since(at[0]).unwrap();
        assert!((2.0..8.0).contains(&apart.as_secs_f64()), "{apart:?}");
        let ffmpeg = find_ffmpeg().unwrap();
        let (_, _, w, h) = even_rect(rect);
        for part in &rec.parts {
            // every frame, as a few pixels
            let o = Command::new(&ffmpeg)
                .args(["-v", "error", "-i"])
                .arg(part)
                .args(["-vf", "scale=8:8:flags=neighbor", "-f", "rawvideo"])
                .args(["-pix_fmt", "rgb24", "-"])
                .output()
                .unwrap();
            assert!(o.stdout.len() > 5 * 8 * 8 * 3);
            for p in o.stdout.as_chunks::<3>().0 {
                assert!(p[2] < 100, "the window over it is in the video: {p:?}");
            }
            let log = Command::new(&ffmpeg).arg("-i").arg(part).output().unwrap();
            let log = String::from_utf8_lossy(&log.stderr).into_owned();
            assert!(log.contains(&format!("{w}x{h}")), "{log}");
        }
    }

    #[test]
    fn ffmpeg_leaves_the_pointer_out() {
        for grab in [Grab::X11(":1".into()), Grab::Gdi] {
            let with = s(ffmpeg_args(
                &grab,
                R,
                Encoder::X264,
                &[],
                true,
                Path::new("r.mp4"),
            ));
            let without = s(ffmpeg_args(
                &grab,
                R,
                Encoder::X264,
                &[],
                false,
                Path::new("r.mp4"),
            ));
            let mouse = |a: &[String]| {
                let i = a.iter().position(|x| x == "-draw_mouse").unwrap();
                a[i + 1].clone()
            };
            assert_eq!(mouse(&with), "1");
            assert_eq!(mouse(&without), "0");
        }
    }

    #[test]
    fn ffmpeg_audio_inputs_come_before_the_output_options() {
        let pos = |a: &[String], w: &[&str]| {
            a.windows(w.len())
                .position(|x| x.iter().map(String::as_str).eq(w.iter().copied()))
                .unwrap_or_else(|| panic!("{w:?} missing in {a:?}"))
        };
        let x11 = s(ffmpeg_args(
            &Grab::X11(":1".into()),
            R,
            Encoder::X264,
            &[Sound::Pulse(PULSE_MIC.into())],
            true,
            Path::new("/t/r.mp4"),
        ));
        let (video, audio, map, codec, enc) = (
            pos(&x11, &["-i", ":1+10,20"]),
            pos(&x11, &["-f", "pulse", "-i", "default"]),
            pos(&x11, &["-map", "0:v:0", "-map", "1:a:0"]),
            pos(&x11, &["-c:a", "aac", "-b:a", "160k"]),
            pos(&x11, &["-c:v", "libx264"]),
        );
        assert!(video < audio && audio < map && map < codec && codec < enc);
        assert_eq!(x11.last().unwrap(), "/t/r.mp4");
        let gdi = s(ffmpeg_args(
            &Grab::Gdi,
            R,
            Encoder::X264,
            &[Sound::Dshow("Microphone (USB)".into())],
            true,
            Path::new("r.mp4"),
        ));
        pos(&gdi, &["-f", "dshow", "-i", "audio=Microphone (USB)"]);
        assert!(pos(&gdi, &["-i", "desktop"]) < pos(&gdi, &["-f", "dshow"]));
        assert_eq!(gdi.last().unwrap(), "r.mp4");
    }

    #[test]
    fn microphone_and_computer_sound_are_mixed() {
        let x11 = s(ffmpeg_args(
            &Grab::X11(":1".into()),
            R,
            Encoder::X264,
            &[
                Sound::Pulse(PULSE_MIC.into()),
                Sound::Pulse(PULSE_SYSTEM.into()),
            ],
            true,
            Path::new("/t/r.mp4"),
        ));
        let joined = x11.join(" ");
        assert!(joined.contains("-f pulse -i default"), "{joined}");
        assert!(joined.contains("-f pulse -i @DEFAULT_MONITOR@"), "{joined}");
        assert!(
            joined.contains(
                "-filter_complex [1:a][2:a]amix=inputs=2:duration=longest:normalize=0[a] -map 0:v:0 -map [a]"
            ),
            "{joined}"
        );
        assert!(!joined.contains("1:a:0"));
        assert!(joined.contains("-c:a aac"));
        // the computer's sound alone is one input, mapped as is
        let sys = s(ffmpeg_args(
            &Grab::X11(":1".into()),
            R,
            Encoder::X264,
            &[Sound::Pulse(PULSE_SYSTEM.into())],
            true,
            Path::new("/t/r.mp4"),
        ))
        .join(" ");
        assert!(sys.contains("-i @DEFAULT_MONITOR@") && sys.contains("-map 1:a:0"));
        assert!(!sys.contains("amix"));
    }

    #[test]
    fn wf_recorder_takes_the_computer_sound_first() {
        let both = Audio {
            mic: true,
            system: true,
            mic_device: Some("usb-mic".into()),
        };
        let a = s(wf_recorder_args("1,2 3x4", &both, Path::new("o.mp4")));
        assert!(a.contains(&"--audio=@DEFAULT_MONITOR@".to_string()));
        assert!(!a.contains(&"-a".to_string()));
    }

    #[test]
    fn computer_sound_is_lined_up_by_the_ends() {
        let f = RawFormat {
            sample: "f32le",
            rate: 48000,
            channels: 2,
        };
        // the sound started 0.4 s before the video: its start is cut
        let a = s(mix_args(
            Path::new("v.mp4"),
            Path::new("s.raw"),
            f,
            0.4,
            false,
            Path::new("o.mp4"),
        ))
        .join(" ");
        assert!(
            a.contains("-i v.mp4 -f f32le -ar 48000 -ac 2 -i s.raw"),
            "{a}"
        );
        assert!(a.contains("[1:a]atrim=start=0.400,asetpts=PTS-STARTPTS,apad[a]"));
        assert!(a.contains("-map 0:v:0 -map [a] -c:v copy"));
        assert!(a.ends_with("o.mp4"));
        // with the microphone: both mixed; a late sound is delayed
        let a = s(mix_args(
            Path::new("v.mp4"),
            Path::new("s.raw"),
            f,
            -0.25,
            true,
            Path::new("o.mp4"),
        ))
        .join(" ");
        assert!(
            a.contains(
                "[1:a]adelay=250:all=1[s];[0:a][s]amix=inputs=2:duration=first:normalize=0[a]"
            ),
            "{a}"
        );
    }

    #[test]
    fn ffmpeg_duration_is_read() {
        let log = "Input #0, mov,mp4, from 'v.mp4':\n  Duration: 00:01:02.50, start: 0.000000, bitrate: 900 kb/s\n";
        assert_eq!(parse_duration(log), Some(62.5));
        assert_eq!(parse_duration("Duration: N/A, bitrate"), None);
        assert_eq!(parse_duration("nothing"), None);
    }

    #[test]
    fn dshow_audio_device_is_parsed() {
        let new = "[dshow @ 000001] DirectShow video devices (some may be both video and audio devices)\n\
[dshow @ 000001]  \"Integrated Camera\" (video)\n\
[dshow @ 000001]     Alternative name \"@device_pnp_\\\\?\\usb#vid\"\n\
[dshow @ 000001] DirectShow audio devices\n\
[dshow @ 000001]  \"Microphone (Realtek(R) Audio)\" (audio)\n\
[dshow @ 000001]     Alternative name \"@device_cm_{33D9}\"\n\
[dshow @ 000001]  \"Headset (USB)\" (audio)\n";
        assert_eq!(
            parse_dshow_audio(new).as_deref(),
            Some("Microphone (Realtek(R) Audio)")
        );
        let old = "[dshow @ 01] DirectShow video devices\n[dshow @ 01]  \"Cam\"\n[dshow @ 01] DirectShow audio devices\n[dshow @ 01]  \"Mic Array\"\n[dshow @ 01]  \"Other\"\n";
        assert_eq!(parse_dshow_audio(old).as_deref(), Some("Mic Array"));
        assert_eq!(parse_dshow_audios(old), ["Mic Array", "Other"]);
        assert_eq!(
            parse_dshow_audios(new),
            ["Microphone (Realtek(R) Audio)", "Headset (USB)"]
        );
    }

    #[test]
    fn pactl_sources_leave_out_the_monitors() {
        let listing = "Source #0\n\tState: SUSPENDED\n\tName: alsa_output.pci.analog-stereo.monitor\n\
\tDescription: Monitor of Built-in Audio\n\tMonitor of Sink: alsa_output.pci.analog-stereo\n\
Source #1\n\tState: RUNNING\n\tName: alsa_input.pci.analog-stereo\n\tDescription: Built-in Audio Analog Stereo\n\
\tMonitor of Sink: n/a\n\tProperties:\n\t\tdevice.description = \"Built-in\"\n\
Source #2\n\tName: alsa_input.usb-mic\n\tMonitor of Sink: n/a\n";
        assert_eq!(
            parse_pactl_sources(listing),
            [
                AudioInput {
                    id: "alsa_input.pci.analog-stereo".into(),
                    name: "Built-in Audio Analog Stereo".into()
                },
                AudioInput {
                    id: "alsa_input.usb-mic".into(),
                    name: "alsa_input.usb-mic".into()
                },
            ]
        );
        let none = "[dshow @ 01]  \"Integrated Camera\" (video)\n";
        assert_eq!(parse_dshow_audio(none), None);
    }

    #[test]
    fn pulse_input_is_detected() {
        let devices = "Devices:\n D. = Demuxing supported\n --\n D  alsa            ALSA audio input\n D  pulse           Pulse audio input\n  E pulse           Pulse audio output\n";
        assert!(lists_device(devices, "pulse"));
        assert!(!lists_device(
            "Devices:\n D  alsa  ALSA audio input\n",
            "pulse"
        ));
        // a description is not a device name
        assert!(!lists_device(" D  alsa  like pulse\n", "pulse"));
    }

    #[test]
    fn wf_recorder_geometry() {
        assert_eq!(
            s(wf_recorder_args(
                "10,20 300x200",
                &Audio::default(),
                Path::new("/t/r.mp4")
            )),
            ["-g", "10,20 300x200", "-x", "yuv420p", "-f", "/t/r.mp4"]
        );
        assert_eq!(
            s(wf_recorder_args(
                "10,20 300x200",
                &Audio {
                    mic: true,
                    ..Audio::default()
                },
                Path::new("/t/r.mp4")
            )),
            [
                "-g",
                "10,20 300x200",
                "-a",
                "-x",
                "yuv420p",
                "-f",
                "/t/r.mp4"
            ]
        );
        let usb = Audio {
            mic: true,
            mic_device: Some("alsa_input.usb".into()),
            ..Audio::default()
        };
        assert!(
            s(wf_recorder_args("1,2 3x4", &usb, Path::new("o.mp4")))
                .contains(&"--audio=alsa_input.usb".to_string())
        );
    }

    #[test]
    fn encoder_falls_back() {
        let x264 = " V....D libx264              libx264 H.264 / AVC\n V....D mpeg4                MPEG-4 part 2";
        assert_eq!(pick_encoder(x264), Encoder::X264);
        let fedora = " V....D libopenh264          OpenH264 H.264\n V....D mpeg4                MPEG-4 part 2";
        assert_eq!(pick_encoder(fedora), Encoder::OpenH264);
        assert_eq!(
            pick_encoder(" V....D mpeg4   MPEG-4 part 2"),
            Encoder::Mpeg4
        );
        // a description mentioning libx264 is not the encoder
        assert_eq!(
            pick_encoder(" V....D h264_vaapi   H.264 (like libx264)"),
            Encoder::Mpeg4
        );
    }

    #[test]
    fn install_commands_per_manager() {
        assert_eq!(
            install_command("apt", &["ffmpeg"]).unwrap(),
            "sudo apt install ffmpeg"
        );
        assert_eq!(
            install_command("dnf", &["ffmpeg"]).unwrap(),
            "sudo dnf install ffmpeg-free"
        );
        assert_eq!(
            install_command("pacman", &["wf-recorder", "slurp"]).unwrap(),
            "sudo pacman -S wf-recorder slurp"
        );
        assert_eq!(
            install_command("zypper", &["ffmpeg"]).unwrap(),
            "sudo zypper install ffmpeg"
        );
        assert_eq!(
            install_command("apt", &["spectacle"]).unwrap(),
            "sudo apt install kde-spectacle"
        );
        assert!(install_command("brew", &["ffmpeg"]).is_none());
    }

    #[test]
    fn winget_package_folder_is_searched() {
        let local = tempfile::tempdir().unwrap();
        let bin = local.path().join("Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-8.0-full_build/bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::create_dir_all(
            local
                .path()
                .join("Microsoft/WinGet/Packages/Other.Tool_x/v1"),
        )
        .unwrap();
        let dirs = winget_dirs(local.path());
        assert!(dirs.contains(&local.path().join("Microsoft/WinGet/Links")));
        assert!(dirs.contains(&bin));
        assert_eq!(dirs.len(), 2);
    }

    #[test]
    fn setup_is_consistent() {
        let s = setup();
        if s.missing.is_empty() {
            assert!(s.command.is_none() && !s.can_install);
        }
    }

    /// Records two segments of a small area (pause in between) with screencapture. Needs the Screen Recording
    /// permission for the terminal: `cargo test -p sc-capture -- --ignored records_segments`.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn records_segments_on_macos() {
        records_segments(true);
        // ScreenCaptureKit, without the pointer (macOS 15+)
        if can_hide_pointer() {
            records_segments(false);
        }
    }

    #[cfg(target_os = "macos")]
    fn records_segments(pointer: bool) {
        let r = Rect {
            x: 0.0,
            y: 0.0,
            w: 200.0,
            h: 120.0,
        };
        let never = AtomicBool::new(false);
        let mut rec = start(Area::Rect(r), Audio::default(), pointer, false, &never)
            .unwrap()
            .unwrap();
        std::thread::sleep(Duration::from_millis(800));
        let t0 = Instant::now();
        rec.pause().unwrap();
        assert!(
            t0.elapsed() < Duration::from_secs(1),
            "pause took {:?}",
            t0.elapsed()
        );
        assert!(rec.is_paused() && !rec.has_exited());
        rec.resume().unwrap();
        std::thread::sleep(Duration::from_millis(800));
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("out.mov");
        let mut joined = 0;
        rec.finish(
            &dest,
            |parts, d| {
                joined = parts.len();
                std::fs::copy(&parts[0], d)
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            },
            |_, _, _| Err("no cut in this test".into()),
        )
        .unwrap();
        assert_eq!(joined, 2);
        assert!(std::fs::metadata(&dest).unwrap().len() > 0);
    }

    /// Records two seconds of a virtual X display when Xvfb and ffmpeg are installed (skipped otherwise).
    #[cfg(target_os = "linux")]
    #[test]
    fn records_an_x11_display() {
        if find_ffmpeg().is_none() || which("Xvfb").is_none() {
            return;
        }
        let display = ":97";
        let mut xvfb = Command::new("Xvfb")
            .args([display, "-screen", "0", "320x240x24"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        std::thread::sleep(Duration::from_millis(800));
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("rec.mp4");
        let mut cmd = Command::new(find_ffmpeg().unwrap());
        let r = Rect {
            x: 10.0,
            y: 10.0,
            w: 201.0,
            h: 100.0,
        };
        let enc = h264_encoder(&find_ffmpeg().unwrap());
        cmd.args(ffmpeg_args(
            &Grab::X11(display.into()),
            r,
            enc,
            &[],
            true,
            &out,
        ))
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
        let tmp = tempfile::tempdir().unwrap();
        let mut rec = Recording {
            child: Some(Runner::Process(cmd.spawn().unwrap())),
            plan: Plan {
                exe: find_ffmpeg().unwrap(),
                name: "ffmpeg".into(),
                args: Vec::new(),
                stop: Stop::Quit,
                native: None,
                window: None,
            },
            area: Area::Rect(r),
            crop: None,
            audio: Audio::default(),
            pointer: true,
            parts: Vec::new(),
            starts: Vec::new(),
            started: None,
            out: out.clone(),
            err: tmp.path().join("none.log"),
            dir: tmp,
        };
        std::thread::sleep(Duration::from_millis(1500));
        assert!(!rec.has_exited(), "ffmpeg stopped early");
        let dest = dir.path().join("saved/Screen Recording.mp4");
        rec.finish(
            &dest,
            |_, _| Err("one segment".into()),
            |_, _, _| Err("no cut".into()),
        )
        .unwrap();
        let _ = xvfb.kill();
        let _ = xvfb.wait();
        assert!(std::fs::metadata(&dest).unwrap().len() > 0);
    }
}
