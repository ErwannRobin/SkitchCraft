//! Screen recording (video capture) commands.
//!
//! `record_screen` runs the whole recording and resolves with the saved video's path when it ends:
//! 1. the area: a whole screen (with several monitors, clicked on one `rec-screen-<n>` overlay per monitor,
//!    `record_screen_picked`), or a region dragged on any screen's `rec-region-<n>` overlay (`record_region_picked`); on
//!    Wayland the system picker (`slurp`) instead; or, for "Record sized window" (`sized`), a window chosen by
//!    name or clicked on the region overlays that is first made the asked size (out of full screen, moved onto its screen, in front:
//!    `sc_capture::sized::resize`), and gets its size back at the end when asked;
//! 2. the recorder process (`sc_capture::record`), with a small always-on-top `rec-bar` window (Stop, Discard) that
//!    is kept out of the recording where the OS allows it; every helper window also shows over full-screen apps
//!    (macOS: on every Space, `join_all_spaces`), so an app in full screen can be recorded;
//! 3. the studio (docs/recording-studio.md): `rec-draw` over the recorded area (live drawing) and, with the camera
//!    option, the `rec-camera` bubble. Both are real windows that are not content-protected, so the recording
//!    shows them; `studio_info`, `studio_camera` and `studio_draw` serve them and the bar. A picked window is
//!    followed where the recorder can ([`Follow`]), and the studio moves along with it. The recorder then sees that
//!    window alone (`StudioInfo::composited`): the studio's windows tell what they show and when ([`Extras`]), and it
//!    is drawn on the video at the end;
//! 4. `stop_recording` (the bar, the main window's status, or any global capture shortcut) saves the video into
//!    `<Videos>/SkitchCraft/`; `cancel_recording` discards it.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use sc_capture::CaptureMode;
use sc_capture::follow::{self, WindowNow};
use sc_capture::record::{Area, Audio, Rect};
use serde::{Deserialize, Serialize};
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::capture::capture_error;
use crate::commands::blocking;
use crate::error::CmdError;
use crate::record_extras::{CameraLook, Extras};
use crate::state::AppState;

/// Label prefix of the region picker overlays, one per monitor (`rec-region-0`, `rec-region-1`…).
pub const REGION_PREFIX: &str = "rec-region-";
/// Label prefix of the screen picker overlays, one per monitor (`rec-screen-0`, `rec-screen-1`…).
pub const SCREEN_PREFIX: &str = "rec-screen-";
/// Label of the recording control bar window.
pub const BAR_LABEL: &str = "rec-bar";
/// Label of the live drawing overlay (transparent, over the recorded area).
pub const DRAW_LABEL: &str = "rec-draw";
/// Label of the camera bubble window.
pub const CAMERA_LABEL: &str = "rec-camera";
/// What shows on screen but not in the video: the selection's handles, the camera's selection, the drawing mode's frame.
/// Over the recorded area, above the drawings and the camera, clicks go through it.
pub const UI_LABEL: &str = "rec-ui";
/// Diameter of the camera bubble at first (points).
const BUBBLE: f64 = 180.0;
/// Room around the bubble inside its window, for its border and shadow (points).
const BUBBLE_SLACK: f64 = 16.0;
/// Distance of the bubble from the corner of the recorded area (points).
const BUBBLE_MARGIN: f64 = 24.0;
/// Time for the hidden window to leave the screen before recording.
const HIDE_DELAY: Duration = Duration::from_millis(250);
const POLL: Duration = Duration::from_millis(50);
/// How often the studio follows its window: once a frame of the screen.
const FOLLOW_POLL: Duration = Duration::from_millis(16);
/// A followed window that was resized keeps its size this long before the recording goes on, where a segment has one
/// size (X11).
const STEADY: Duration = Duration::from_millis(300);
/// How many times a recorder may fail to start on a followed window that is changing.
const RESUME_TRIES: u32 = 5;
/// How often the big pointer follows the mouse.
const POINTER_POLL: Duration = Duration::from_millis(8);
/// The pickers take the keyboard focus (Esc, hover in the webview). Not on macOS: focusing a window activates the
/// app, which can switch away from a full-screen app's Space; there the backend sends the pointer
/// (`record-pointer`) and Esc is a global shortcut while picking.
const FOCUS_PICKERS: bool = !cfg!(target_os = "macos");
/// How often a picker follows the pointer (about once a frame).
const PICK_POLL: Duration = Duration::from_millis(16);
/// The hovered screen is sent again this often (in `PICK_POLL` ticks), for an overlay that loaded late.
const HOVER_REPEAT: u32 = 15;
/// Size of the control bar (logical pixels).
/// One row; the bar resizes itself for the drawing row.
const BAR_SIZE: (f64, f64) = (400.0, 44.0);

/// True for the helper windows of a recording (they never receive app-level events).
pub fn is_helper(label: &str) -> bool {
    label.starts_with("rec-") || crate::pin::is_pin(label)
}

/// Where a picker overlay sends its answer (`None` when dismissed), while the picker is open.
type Answer<T> = Mutex<Option<Sender<Option<T>>>>;

/// One recording at a time.
#[derive(Default)]
pub struct RecordState {
    busy: AtomicBool,
    /// The recorder runs (a shortcut stops it instead of starting a capture).
    active: AtomicBool,
    stop: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    /// Where a region overlay sends the dragged region or the clicked window, `None` when dismissed.
    picked: Answer<OverlayPick>,
    /// Where a screen overlay sends the index of the clicked monitor, `None` when dismissed.
    screen_picked: Answer<usize>,
    /// Asked for by the bar or the main window: pause (true) or record (false). A recording starts paused.
    pause: Arc<AtomicBool>,
    /// Asked for by the bar: record the microphone (from the next segment; a running one restarts).
    audio: Arc<AtomicBool>,
    /// Asked for by the bar: which microphone (an `AudioInput` id, `None`: the default input; likewise).
    mic_device: Arc<Mutex<Option<String>>>,
    /// Asked for by the bar: record the computer's own sound (likewise).
    system_audio: Arc<AtomicBool>,
    /// Asked for by the bar: how the video shows the pointer (likewise; Big is drawn by the overlay at once).
    pointer: Arc<Mutex<Pointer>>,
    /// The region overlays pick a window (a click) instead of a dragged region.
    window_pick: AtomicBool,
    /// A region is being dragged on an overlay: Space then moves it, instead of picking a window.
    dragging: AtomicBool,
    /// The overlays pick what a screenshot takes, not a recording ([`Picking`]).
    region: Mutex<Option<RegionOffer>>,
    /// The clicked window is made this size (pixels) before it is captured or recorded: only the windows that can be
    /// resized are offered, and Space does not go to a region.
    sized: Mutex<Option<(u32, u32)>>,
    /// The label of the window that started the recording, when it is hidden for it (not offered as a window).
    hidden: Mutex<Option<String>>,
    /// Where the running recording is, `None` when none runs.
    clock: Arc<Mutex<Option<Clock>>>,
    /// The studio of the running recording (`None` when none runs).
    studio: Mutex<Option<Studio>>,
}

/// A region overlay's answer.
#[derive(Debug, Clone, Copy, PartialEq)]
struct OverlayPick {
    /// The index of its monitor.
    screen: usize,
    rect: PhysRect,
    /// The clicked window's id (`None`: a dragged region).
    window: Option<u64>,
}

/// What was picked for a screenshot (rectangles in the units of [`sc_capture::capture_rect`]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Picked {
    Region(RegionPick),
    Window { id: u64, rect: Rect },
    Screen(Rect),
}

/// The area of a region screenshot, and the screen it was picked on.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RegionPick {
    screen: PhysRect,
    rect: PhysRect,
}

impl RegionPick {
    /// In the units of [`sc_capture::capture_rect`].
    pub fn units(&self) -> Rect {
        self.rect.units()
    }
}

/// What the region overlays offer for a screenshot: the last area, with the index of its monitor. It can be moved on
/// its screen; Esc takes it away (`None`), to pick another area.
#[derive(Debug, Clone, Copy)]
struct RegionOffer {
    last: Option<(usize, PhysRect)>,
    /// Its screen, which it does not leave.
    screen: Option<PhysRect>,
    /// The area is for a scrolling capture.
    scroll: bool,
}

/// What the studio windows need to know about the recording (`studio_info`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioInfo {
    /// The recorded area in logical points, global desktop space (macOS points; elsewhere physical pixels divided
    /// by `scale`).
    area: Rect,
    /// Scale factor of the screen showing the area.
    scale: f64,
    /// The microphone is recorded.
    audio: bool,
    /// The microphone can be recorded here (the bar offers its switch).
    can_audio: bool,
    /// Which microphone (an `AudioInput` id), `None`: the default input.
    mic_device: Option<String>,
    /// The computer's own sound is recorded.
    system_audio: bool,
    /// The computer's own sound can be recorded here (the bar offers its switch).
    can_system_audio: bool,
    /// The camera bubble is open.
    camera: bool,
    /// How the video shows the pointer; with `big`, the drawing overlay draws it (`studio-pointer` events).
    pointer: Pointer,
    /// The pointer can be left out here (the bar offers its button).
    can_hide_pointer: bool,
    /// The recorder follows a window and sees it alone: the camera and the drawings are drawn on the video at the end,
    /// and their windows tell what they show (`studio_drawings`, `studio_camera_picture`).
    composited: bool,
}

/// [`StudioInfo`] and the recorded area in the units of the windows API.
#[derive(Debug, Clone)]
struct Studio {
    info: StudioInfo,
    area: PhysRect,
    /// The camera fills the recorded area (it then goes under the drawings).
    camera_full: bool,
    /// What the studio shows, to draw it on the video at the end ([`StudioInfo::composited`]).
    extras: Option<Arc<Extras>>,
    /// When the area last moved, and the camera bubble's place in it before that: its window comes a little later.
    moved: Option<Instant>,
    bubble: Option<Rect>,
}

/// What a recording takes besides the screen (`record_screen`'s `options`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RecordOptions {
    /// Record the microphone.
    pub audio: bool,
    /// Which microphone (an `AudioInput` id), `None`: the default input.
    pub mic_device: Option<String>,
    /// Record the computer's own sound (what it plays).
    pub system_audio: bool,
    /// Show the camera bubble.
    pub camera: bool,
    /// How the video shows the mouse pointer.
    pub pointer: Pointer,
}

/// "Record sized window" (`record_screen`'s `sized`): the window `id` of `sizable_windows`, or without one the window
/// the user clicks, made `width` x `height` pixels of video.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SizedRecord {
    pub id: Option<u64>,
    pub width: u32,
    pub height: u32,
    /// Give the window its size (and full screen) back when the recording ends.
    pub restore: bool,
}

/// The window of a [`SizedRecord`], made its size: what is recorded, and how it gets its size back.
struct SizedWindow {
    resized: sc_capture::sized::Resized,
    resizer: Box<dyn sc_capture::sized::Resizer + Send>,
    /// The window's rectangle.
    rect: PhysRect,
    /// Its screen.
    screen: PhysRect,
    restore: bool,
}

/// Makes the window `target` the size `sized` asks for, on its screen, and puts it in front.
async fn size_window(
    app: &AppHandle,
    target: sc_capture::window_list::WindowInfo,
    sized: SizedRecord,
) -> Result<SizedWindow, CmdError> {
    let app = app.clone();
    let monitors = app.available_monitors().unwrap_or_default();
    blocking(move || {
        let resizer: Box<dyn sc_capture::sized::Resizer + Send> =
            match crate::capture::own_resizer(&app, &target) {
                Some(w) => Box::new(crate::capture::OwnResizer(w)),
                None if sc_capture::sized::allowed() => Box::new(sc_capture::sized::System),
                None => return Err(capture_error(sc_capture::CaptureError::ResizeDenied)),
            };
        let m = monitor_of(&monitors, &target.rect)
            .ok_or_else(|| CmdError::new("unavailable", "no screen found"))?;
        // pixels per window unit: points on macOS, physical pixels elsewhere
        let scale = if cfg!(target_os = "macos") {
            m.scale_factor()
        } else {
            1.0
        };
        let resized = sc_capture::sized::resize(
            &target,
            sized.width,
            sized.height,
            scale,
            work_rect(m).units(),
            &*resizer,
        )
        .map_err(capture_error)?;
        if !resized.exact {
            log::warn!(
                "the window kept another size than {} × {}",
                sized.width,
                sized.height
            );
        }
        sc_capture::sized::raise(&resized.window);
        Ok(SizedWindow {
            rect: from_units(resized.window.rect, m.scale_factor()),
            screen: monitor_rect(m),
            resized,
            resizer,
            restore: sized.restore,
        })
    })
    .await
}

/// The monitor that shows most of `r` (desktop units).
fn monitor_of<'a>(monitors: &'a [tauri::Monitor], r: &Rect) -> Option<&'a tauri::Monitor> {
    let overlap = |m: &tauri::Monitor| {
        let u = monitor_rect(m).units();
        let w = (r.x + r.w).min(u.x + u.w) - r.x.max(u.x);
        let h = (r.y + r.h).min(u.y + u.h) - r.y.max(u.y);
        w.max(0.0) * h.max(0.0)
    };
    monitors
        .iter()
        .map(|m| (overlap(m), m))
        .filter(|(a, _)| *a > 0.0)
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, m)| m)
}

/// The part of `r` that `screen` shows.
fn cut_to(r: Rect, screen: Rect) -> Rect {
    let (x, y) = (r.x.max(screen.x), r.y.max(screen.y));
    Rect {
        x,
        y,
        w: ((r.x + r.w).min(screen.x + screen.w) - x).max(0.0),
        h: ((r.y + r.h).min(screen.y + screen.h) - y).max(0.0),
    }
}

/// The part of `r` (desktop units) on the screen that shows most of it; `None` when no screen does.
pub(crate) fn on_one_screen(app: &AppHandle, r: Rect) -> Option<Rect> {
    let monitors = app.available_monitors().ok()?;
    let screen = monitor_rect(monitor_of(&monitors, &r)?).units();
    Some(cut_to(r, screen))
}

/// A rectangle in desktop units ([`PhysRect::units`]) on a screen of `scale`.
fn from_units(r: Rect, scale: f64) -> PhysRect {
    let s = if cfg!(target_os = "macos") {
        scale
    } else {
        1.0
    };
    PhysRect {
        x: r.x * s,
        y: r.y * s,
        w: r.w * s,
        h: r.h * s,
        scale,
    }
}

/// A monitor's work area (without the menu bar, the Dock or the task bar).
fn work_rect(m: &tauri::Monitor) -> PhysRect {
    let a = m.work_area();
    PhysRect {
        x: a.position.x as f64,
        y: a.position.y as f64,
        w: a.size.width as f64,
        h: a.size.height as f64,
        scale: m.scale_factor(),
    }
}

/// How a recording shows the mouse pointer (`RecordOptions::pointer`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Pointer {
    /// Left out of the video.
    Hidden,
    /// As the recorder draws it.
    #[default]
    Normal,
    /// Left out by the recorder and drawn big on the drawing overlay, so the video shows the big one.
    Big,
}

/// Where the drawing overlay draws the big pointer: CSS pixels of that window, `None` outside it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
struct PointerAt {
    x: f64,
    y: f64,
}

/// What the recording does now (`record-state` event, `record_status`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Recording,
    Pausing,
    Paused,
    Resuming,
    Stopping,
}

/// The time recorded so far, without the pauses.
#[derive(Debug, Clone, Copy)]
struct Clock {
    phase: Phase,
    recorded: Duration,
    /// The recording ends because the followed window was closed.
    window_closed: bool,
    /// How much of the video has the studio's extras drawn on it (percent, `None` when that is not being done).
    drawn: Option<u8>,
    /// They could not be drawn: the video is without them.
    extras_lost: bool,
    /// When the running segment started (`None` unless recording).
    since: Option<Instant>,
    can_pause: bool,
}

impl Clock {
    fn status(&self) -> RecordStatus {
        let ms = self.recorded + self.since.map_or(Duration::ZERO, |t| t.elapsed());
        RecordStatus {
            phase: self.phase,
            recorded_ms: ms.as_millis() as u64,
            can_pause: self.can_pause,
            window_closed: self.window_closed,
            drawn: self.drawn,
            extras_lost: self.extras_lost,
        }
    }

    /// Moves to `phase`; the segment clock runs only while recording.
    fn set(&mut self, phase: Phase) {
        if let Some(t) = self.since.take() {
            self.recorded += t.elapsed();
        }
        if phase == Phase::Recording {
            self.since = Some(Instant::now());
        }
        self.phase = phase;
    }
}

/// The recording's state as the bar and the main window show it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordStatus {
    phase: Phase,
    /// Time recorded so far (pauses excluded), when the status was taken.
    recorded_ms: u64,
    can_pause: bool,
    window_closed: bool,
    drawn: Option<u8>,
    extras_lost: bool,
}

/// Sets the phase and tells every window (`record-state`).
fn set_phase(app: &AppHandle, clock: &Mutex<Option<Clock>>, phase: Phase) {
    tell_clock(app, clock, |c| c.set(phase));
}

/// Changes the recording's state and tells every window (`record-state`).
fn tell_clock(app: &AppHandle, clock: &Mutex<Option<Clock>>, change: impl FnOnce(&mut Clock)) {
    let status = clock.lock().ok().and_then(|mut c| {
        let c = c.as_mut()?;
        change(c);
        Some(c.status())
    });
    if let Some(status) = status {
        let _ = app.emit("record-state", status);
    }
}

/// Clears the state when the command ends, whatever path it takes.
struct Reset<'a>(&'a RecordState);

impl Drop for Reset<'_> {
    fn drop(&mut self) {
        self.0.active.store(false, Ordering::SeqCst);
        if let Ok(mut p) = self.0.picked.lock() {
            *p = None;
        }
        if let Ok(mut p) = self.0.screen_picked.lock() {
            *p = None;
        }
        if let Ok(mut c) = self.0.clock.lock() {
            *c = None;
        }
        if let Ok(mut s) = self.0.studio.lock() {
            *s = None;
        }
        self.0.window_pick.store(false, Ordering::SeqCst);
        self.0.dragging.store(false, Ordering::SeqCst);
        if let Ok(mut r) = self.0.region.lock() {
            *r = None;
        }
        if let Ok(mut s) = self.0.sized.lock() {
            *s = None;
        }
        if let Ok(mut h) = self.0.hidden.lock() {
            *h = None;
        }
        self.0.busy.store(false, Ordering::SeqCst);
    }
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(RecordState::default());
    // a run that ended with the pointer big (crash) leaves it so: back to the user's size
    sc_capture::record::restore_pointer_size();
    Ok(())
}

/// A recording is being set up or runs (macOS: the app is an accessory app meanwhile, see `record_screen`).
pub fn busy(app: &AppHandle) -> bool {
    app.try_state::<RecordState>()
        .is_some_and(|s| s.busy.load(Ordering::SeqCst))
}

/// Stops the running recording (it is saved); false when none runs. Used by the global capture shortcuts.
pub fn stop_if_recording(app: &AppHandle) -> bool {
    let Some(state) = app.try_state::<RecordState>() else {
        return false;
    };
    if state.busy.load(Ordering::SeqCst) {
        if state.active.load(Ordering::SeqCst) {
            state.stop.store(true, Ordering::SeqCst);
        }
        return true;
    }
    false
}

/// A desktop rectangle in physical pixels, with the scale factor of its monitor.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PhysRect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    scale: f64,
}

impl PhysRect {
    /// In the recorder's units: points on macOS, physical pixels elsewhere.
    fn to_area(self) -> Area {
        Area::Rect(self.units())
    }

    /// In desktop units: points on macOS (one coordinate space for all screens, whatever their scale), physical
    /// pixels elsewhere.
    fn units(self) -> Rect {
        let s = if cfg!(target_os = "macos") {
            self.scale.max(0.1)
        } else {
            1.0
        };
        Rect {
            x: self.x / s,
            y: self.y / s,
            w: self.w / s,
            h: self.h / s,
        }
    }

    /// In logical points, global (the physical position and size divided by the scale of the area's screen).
    fn logical(self) -> Rect {
        let s = self.scale.max(0.1);
        Rect {
            x: self.x / s,
            y: self.y / s,
            w: self.w / s,
            h: self.h / s,
        }
    }
}

/// A rectangle in CSS pixels of the overlay window.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct CssRect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// The overlay rectangle on the desktop: `origin` is the window's inner position (physical pixels).
fn css_to_phys(r: CssRect, origin: (f64, f64), scale: f64) -> PhysRect {
    PhysRect {
        x: origin.0 + r.x * scale,
        y: origin.1 + r.y * scale,
        w: r.w * scale,
        h: r.h * scale,
        scale,
    }
}

/// The monitor under the mouse pointer (else the window's, else the primary one).
fn monitor_here(app: &AppHandle, window: &WebviewWindow) -> Option<tauri::Monitor> {
    app.cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
}

fn monitor_rect(m: &tauri::Monitor) -> PhysRect {
    PhysRect {
        x: m.position().x as f64,
        y: m.position().y as f64,
        w: m.size().width as f64,
        h: m.size().height as f64,
        scale: m.scale_factor(),
    }
}

fn window_error(e: tauri::Error) -> CmdError {
    CmdError::new("io", format!("could not open a window: {e}"))
}

/// The monitor index in a picker overlay label (`<prefix><index>`).
fn overlay_index(label: &str, prefix: &str) -> Option<usize> {
    label.strip_prefix(prefix)?.parse().ok()
}

/// Moves a helper window to `r`'s top left corner, and gives it `r`'s size when `size`.
///
/// macOS takes points: tao converts physical units with the scale of the screen the window is on *before* the
/// move, which misplaces it on a screen of another scale (a 1x screen next to Retina ones).
fn place(w: &WebviewWindow, r: PhysRect, size: bool) {
    let p = r.units();
    if cfg!(target_os = "macos") {
        let _ = w.set_position(LogicalPosition::new(p.x, p.y));
        if size {
            let _ = w.set_size(LogicalSize::new(p.w, p.h));
        }
    } else {
        let _ = w.set_position(PhysicalPosition::new(
            p.x.round() as i32,
            p.y.round() as i32,
        ));
        if size {
            let _ = w.set_size(PhysicalSize::new(
                p.w.round().max(1.0) as u32,
                p.h.round().max(1.0) as u32,
            ));
        }
    }
}

/// macOS: the helper window shows on every Space, a full-screen app's Space too (`CanJoinAllSpaces`,
/// `FullScreenAuxiliary`): the pickers open over a full-screen app, and the bar and the studio stay on screen when the
/// user moves to another Space while recording. Elsewhere an always-on-top window already shows over full-screen apps.
pub(crate) fn join_all_spaces(w: &WebviewWindow) {
    set_all_spaces(w, true);
}

/// macOS: the window shows over full-screen apps, and on every Space (`all`) or only on the one it is on.
pub(crate) fn set_all_spaces(w: &WebviewWindow, all: bool) {
    #[cfg(target_os = "macos")]
    {
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
            let Ok(ptr) = w2.ns_window() else { return };
            if ptr.is_null() {
                return;
            }
            // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
            let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
            let base = (ns.collectionBehavior() | NSWindowCollectionBehavior::FullScreenAuxiliary)
                & !NSWindowCollectionBehavior::MoveToActiveSpace;
            ns.setCollectionBehavior(if all {
                base | NSWindowCollectionBehavior::CanJoinAllSpaces
            } else {
                base & !NSWindowCollectionBehavior::CanJoinAllSpaces
            });
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (w, all);
}

/// Opens one transparent picker overlay per monitor (`<prefix><index>`), the one under the pointer focused.
fn open_overlays(
    app: &AppHandle,
    prefix: &str,
    title: &str,
    monitors: &[tauri::Monitor],
    here: &tauri::Monitor,
) -> Result<(), CmdError> {
    close_overlays(app, prefix);
    for (i, m) in monitors.iter().enumerate() {
        let focus = m.position() == here.position() && m.size() == here.size();
        let w = WebviewWindowBuilder::new(app, format!("{prefix}{i}"), WebviewUrl::default())
            .title(title)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(focus && FOCUS_PICKERS)
            // the first click on an overlay that is not focused (another monitor) already picks
            .accept_first_mouse(true)
            .initialization_script(PICKER_SCRIPT)
            .visible(false)
            .build()
            .map_err(window_error)?;
        join_all_spaces(&w);
        place(&w, monitor_rect(m), true);
        let _ = w.show();
        if focus && FOCUS_PICKERS {
            let _ = w.set_focus();
        }
    }
    Ok(())
}

fn close_overlays(app: &AppHandle, prefix: &str) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(prefix) {
            let _ = w.destroy();
        }
    }
}

/// Hides the overlays at once so that none is in the recording.
fn hide_overlays(app: &AppHandle, prefix: &str) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(prefix) {
            let _ = w.hide();
        }
    }
}

/// Shows the overlays and waits for their answer (`None` when dismissed or canceled).
async fn pick<T: Send + 'static>(
    app: &AppHandle,
    slot: &Answer<T>,
    prefix: &str,
    title: &str,
    monitors: &[tauri::Monitor],
    here: &tauri::Monitor,
    cancel: &Arc<AtomicBool>,
) -> Result<Option<T>, CmdError> {
    // the screen picker highlights the screen under the pointer; a region drag must keep its window focused
    let follow_pointer = prefix == SCREEN_PREFIX;
    let keys = (!FOCUS_PICKERS).then(|| PickerKeys::register(app, prefix, cancel.clone()));
    let (tx, rx) = channel();
    *slot
        .lock()
        .map_err(|_| CmdError::new("io", "state lock poisoned"))? = Some(tx);
    let opened = open_overlays(app, prefix, title, monitors, here);
    let picked = match opened {
        Ok(()) => {
            let c = cancel.clone();
            let (app, prefix) = (app.clone(), prefix.to_string());
            let screens: Vec<PhysRect> = monitors.iter().map(monitor_rect).collect();
            let (mut last, mut ticks) = (None, 0u32);
            let mut last_at: Option<(usize, PointerAt)> = None;
            let pointer_scale = pointer_scale(&app);
            // The overlays are told which screen the pointer is on (`record-hover`): a webview only sees the
            // pointer while its window is focused, so CSS hover lags and can stay on a screen the pointer left.
            // That overlay is also focused, for Esc.
            let tick = move || {
                if !follow_pointer && FOCUS_PICKERS {
                    return;
                }
                // unfocused pickers (macOS): the region picker gets the pointer to show the window under it
                if !FOCUS_PICKERS && !follow_pointer {
                    let at = app.cursor_position().ok().and_then(|p| {
                        let (x, y) = (p.x / pointer_scale, p.y / pointer_scale);
                        screens.iter().enumerate().find_map(|(i, m)| {
                            let s = m.scale.max(0.1);
                            pointer_in(x, y, (m.x / s, m.y / s), (m.w / s, m.h / s)).map(|a| (i, a))
                        })
                    });
                    if at != last_at {
                        if let Some((old, _)) = last_at
                            && at.is_none_or(|(i, _)| i != old)
                        {
                            let _ = app.emit_to(
                                format!("{prefix}{old}"),
                                "record-pointer",
                                None::<PointerAt>,
                            );
                        }
                        if let Some((i, a)) = at {
                            let _ = app.emit_to(format!("{prefix}{i}"), "record-pointer", Some(a));
                        }
                        last_at = at;
                    }
                    return;
                }
                let i = pointer_monitor(&app, &screens).or(last);
                ticks += 1;
                if i != last {
                    last = i;
                    ticks = 0;
                    if FOCUS_PICKERS
                        && let Some(w) =
                            i.and_then(|i| app.get_webview_window(&format!("{prefix}{i}")))
                    {
                        let _ = w.set_focus();
                    }
                }
                if ticks % HOVER_REPEAT == 0
                    && let Some(i) = i
                {
                    let _ = app.emit("record-hover", i);
                }
            };
            blocking(move || Ok(wait_pick(rx, &c, tick))).await
        }
        Err(e) => Err(e),
    };
    close_overlays(app, prefix);
    if let Some(keys) = keys {
        keys.release(app);
    }
    picked
}

/// The pickers' keys as global shortcuts while the unfocused pickers are open: Esc does what it does in a picker (it
/// cancels, or takes the offered area away first), Enter captures the last area again when one is offered, and Space
/// switches between a region and a window ([`space`]).
pub(crate) struct PickerKeys(Vec<&'static str>);

impl PickerKeys {
    pub(crate) fn register(app: &AppHandle, prefix: &str, cancel: Arc<AtomicBool>) -> Self {
        let mut keys = Vec::new();
        if on_key(app, "Escape", move |app| {
            if !clear_offered_region(app) {
                cancel.store(true, Ordering::SeqCst);
            }
        }) {
            keys.push("Escape");
        }
        if prefix == REGION_PREFIX {
            if last_region(app).is_some() && on_key(app, "Enter", pick_last_region) {
                keys.push("Enter");
            }
            if on_key_change(app, "Space", space) {
                keys.push("Space");
            }
        }
        Self(keys)
    }

    pub(crate) fn release(self, app: &AppHandle) {
        use tauri_plugin_global_shortcut::GlobalShortcutExt;
        for key in self.0 {
            let _ = app.global_shortcut().unregister(key);
        }
    }
}

/// Runs `f` when `key` is pressed, whatever app has the focus; false when the key cannot be taken.
fn on_key(
    app: &AppHandle,
    key: &'static str,
    f: impl Fn(&AppHandle) + Send + Sync + 'static,
) -> bool {
    on_key_change(app, key, move |app, down| {
        if down {
            f(app);
        }
    })
}

/// Runs `f` when `key` is pressed (true) and released (false), whatever app has the focus; false when the key cannot be
/// taken.
fn on_key_change(
    app: &AppHandle,
    key: &'static str,
    f: impl Fn(&AppHandle, bool) + Send + Sync + 'static,
) -> bool {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let gs = app.global_shortcut();
    let _ = gs.unregister(key);
    gs.on_shortcut(key, move |app, _, e| {
        f(app, e.state == ShortcutState::Pressed);
    })
    .map_err(|e| log::warn!("{key} while picking: {e}"))
    .is_ok()
}

/// What `cursor_position` is divided by to get desktop points (macOS: tao scales the pointer by the *main* screen's
/// factor, whatever screen it is on) or the windows' own units elsewhere (1: physical pixels, like the monitors).
fn pointer_scale(app: &AppHandle) -> f64 {
    if cfg!(target_os = "macos") {
        app.primary_monitor()
            .ok()
            .flatten()
            .map_or(1.0, |m| m.scale_factor())
            .max(0.1)
    } else {
        1.0
    }
}

/// Where the control bar goes (as `placeBar` in `app/src/record/studio.ts`, which places it again once its size is
/// known): centered on the recorded `area`, just above it when there is room on the `monitor`, else just below it,
/// else inside it at the top (a whole screen, a full-screen app).
fn bar_rect(monitor: &PhysRect, area: PhysRect, size: (f64, f64)) -> PhysRect {
    let s = monitor.scale;
    let (bw, bh) = (size.0 * s, size.1 * s);
    let margin = 12.0 * s;
    // below the macOS menu bar / the top edge
    let inset = if cfg!(target_os = "macos") {
        40.0
    } else {
        12.0
    } * s;
    let (min_x, max_x) = (monitor.x + margin, monitor.x + monitor.w - bw - margin);
    let x = (area.x + (area.w - bw) / 2.0)
        .min(max_x.max(min_x))
        .max(min_x);
    let (min_y, max_y) = (monitor.y + inset, monitor.y + monitor.h - margin);
    let (above, below) = (area.y - margin - bh, area.y + area.h + margin);
    let y = if above >= min_y {
        above
    } else if below + bh <= max_y {
        below
    } else {
        (area.y + margin).max(min_y)
    };
    PhysRect {
        x: x.round(),
        y: y.min(max_y - bh).round(),
        w: bw,
        h: bh,
        scale: s,
    }
}

/// Opens the control bar over the recorded area (see [`bar_rect`]; the whole monitor when the area is not known).
fn open_bar(app: &AppHandle, monitor: &PhysRect, area: Option<PhysRect>) -> Result<(), CmdError> {
    if let Some(old) = app.get_webview_window(BAR_LABEL) {
        let _ = old.destroy();
    }
    // two rows: the controls and the drawing tools
    let bar = bar_rect(
        monitor,
        area.unwrap_or(*monitor),
        (BAR_SIZE.0, BAR_SIZE.1 * 2.0),
    );
    let w = WebviewWindowBuilder::new(app, BAR_LABEL, WebviewUrl::default())
        .title(sc_capture::record::BAR_TITLE)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        // the first click on the bar acts at once (the app is usually not active while recording)
        .accept_first_mouse(true)
        // macOS and Windows leave the bar out of screen recordings
        .content_protected(true)
        .initialization_script(HELPER_SCRIPT)
        .inner_size(BAR_SIZE.0, BAR_SIZE.1)
        .visible(false)
        .build()
        .map_err(window_error)?;
    join_all_spaces(&w);
    let _ = w.set_size(LogicalSize::new(BAR_SIZE.0, BAR_SIZE.1));
    place(&w, bar, false);
    let _ = w.show();
    Ok(())
}

/// The answer to a permission the page of a studio window asks for. The camera bubble gets the camera at once: it only
/// opens when the user turns the camera on, and WebView2 would otherwise ask on behalf of "tauri.localhost", a name the
/// user does not know. The system's own camera privacy setting still applies.
fn page_permission(label: &str, kind: PermissionKind) -> PermissionResponse {
    if label == CAMERA_LABEL && kind == PermissionKind::Camera {
        PermissionResponse::Allow
    } else {
        PermissionResponse::Default
    }
}

/// A transparent, undecorated, always-on-top helper window of the studio over `rect`. Content-protected only when
/// `hidden_from_video` (macOS and Windows then leave it out of the recording); otherwise the recording shows it. Not
/// focused when it opens (`focusable` false: it can never become the key window, so it does not take the keyboard
/// from the apps below).
fn studio_window(
    app: &AppHandle,
    label: &str,
    title: &str,
    rect: PhysRect,
    focusable: bool,
    hidden_from_video: bool,
    script: Option<&str>,
) -> Result<WebviewWindow, CmdError> {
    close(app, label);
    let size = rect.logical();
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::default())
        .title(title)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // GTK gives a window that is not resizable a size of its own; without borders, nobody can resize it anyway
        .resizable(cfg!(target_os = "linux"))
        .focused(false)
        .focusable(focusable)
        // the first press after clicking the bar is not swallowed
        .accept_first_mouse(true)
        .content_protected(hidden_from_video)
        .initialization_script(format!("{}{HELPER_SCRIPT}", script.unwrap_or_default()))
        .on_permission_request(|webview, kind| page_permission(webview.label(), kind))
        // GTK gives a window that is not resizable the size it was built with, whatever `place` asks for after
        .inner_size(size.w, size.h)
        .visible(false)
        .build()
        .map_err(window_error)?;
    join_all_spaces(&w);
    place(&w, rect, true);
    let _ = w.show();
    Ok(w)
}

/// The countdown window of a timed capture.
const COUNTDOWN_LABEL: &str = "rec-countdown";
/// The outline of what a timed capture will take, while the countdown runs; clicks go through it.
const COUNTDOWN_FRAME_LABEL: &str = "rec-countdown-frame";
/// Side of the countdown window, in points.
const COUNTDOWN_SIDE: f64 = 128.0;

/// A timed capture's countdown window, the outline of the picked area and the Escape that cancels; dropping it takes
/// them all away, so none is in the shot and the picker that follows gets Escape back.
pub(crate) struct Countdown {
    app: AppHandle,
    /// Where the countdown and the outline are; `None`: nothing was picked yet.
    area: Option<Rect>,
    escape: Option<PickerKeys>,
}

impl Countdown {
    /// Moves the countdown and the outline to `area` (desktop units), where the picked window is now. Not on the main thread.
    pub(crate) fn follow(&mut self, area: Rect) {
        if self.area.is_none_or(|old| old == area) {
            return;
        }
        let monitors = self.app.available_monitors().unwrap_or_default();
        let Some(monitor) = monitor_of(&monitors, &area) else {
            return;
        };
        if let Some(w) = self.app.get_webview_window(COUNTDOWN_FRAME_LABEL) {
            // GTK shrinks only a resizable window. Not when it opens: tao takes it back once the window shows. The
            // user cannot resize it, clicks go through it
            #[cfg(target_os = "linux")]
            let _ = w.set_resizable(true);
            place(&w, outline_rect(area, monitor), true);
        }
        if let Some(w) = self.app.get_webview_window(COUNTDOWN_LABEL) {
            place(&w, countdown_rect(Some(area), monitor), false);
        }
        self.area = Some(area);
    }
}

impl Drop for Countdown {
    fn drop(&mut self) {
        if let Some(escape) = self.escape.take() {
            escape.release(&self.app);
        }
        close(&self.app, COUNTDOWN_LABEL);
        close(&self.app, COUNTDOWN_FRAME_LABEL);
    }
}

/// `area` (desktop units) with room around it for its outline.
fn framed(area: Rect) -> Rect {
    let g = SCROLL_FRAME_MARGIN;
    Rect {
        x: area.x - g,
        y: area.y - g,
        w: area.w + 2.0 * g,
        h: area.h + 2.0 * g,
    }
}

/// The window of the outline around `area`, cut to its screen: at a screen's edge the line is drawn inside the area
/// instead of out of sight or on the next screen (it is gone before the picture).
fn outline_rect(area: Rect, monitor: &tauri::Monitor) -> PhysRect {
    let screen = monitor_rect(monitor).units();
    from_units(cut_to(framed(area), screen), monitor.scale_factor())
}

/// Where the countdown's window goes (desktop units): centered on `area`, kept on `screen`; without an area, at the
/// top center of the screen.
fn countdown_square(area: Option<Rect>, screen: Rect) -> Rect {
    let side = COUNTDOWN_SIDE;
    let (x, y) = match area.map(|a| cut_to(a, screen)) {
        Some(a) => (a.x + (a.w - side) / 2.0, a.y + (a.h - side) / 2.0),
        None => (screen.x + (screen.w - side) / 2.0, screen.y + side),
    };
    Rect {
        x: x.min(screen.x + screen.w - side).max(screen.x),
        y: y.min(screen.y + screen.h - side).max(screen.y),
        w: side,
        h: side,
    }
}

/// [`countdown_square`] on `monitor`. Desktop units are physical pixels except on macOS, so the side is scaled there.
fn countdown_rect(area: Option<Rect>, monitor: &tauri::Monitor) -> PhysRect {
    let screen = monitor_rect(monitor).units();
    let scale = monitor.scale_factor();
    let unit = if cfg!(target_os = "macos") {
        1.0
    } else {
        scale
    };
    let in_points = |r: Rect| Rect {
        x: r.x / unit,
        y: r.y / unit,
        w: r.w / unit,
        h: r.h / unit,
    };
    let r = countdown_square(area.map(in_points), in_points(screen));
    from_units(
        Rect {
            x: r.x * unit,
            y: r.y * unit,
            w: r.w * unit,
            h: r.h * unit,
        },
        scale,
    )
}

/// Outlines `area` for a timed capture.
fn open_outline(app: &AppHandle, area: Rect, monitor: &tauri::Monitor) -> Result<(), CmdError> {
    let w = studio_window(
        app,
        COUNTDOWN_FRAME_LABEL,
        "Timed capture frame",
        outline_rect(area, monitor),
        false,
        true,
        None,
    )?;
    let _ = w.set_ignore_cursor_events(true);
    Ok(())
}

/// Shows the countdown of `delay` in the middle of `area` (desktop units) and outlines it; without an area, at the top
/// center of the screen under the mouse.
/// Content-protected, so macOS and Windows leave it out of the shot; the windows are closed before the capture anyway
/// (Linux has no content protection). Without a window the wait still happens, Escape still cancels.
pub(crate) fn open_countdown(
    window: &WebviewWindow,
    area: Option<Rect>,
    delay: Duration,
    cancel: Arc<AtomicBool>,
) -> Countdown {
    let app = window.app_handle();
    let until = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        + delay;
    let monitors = app.available_monitors().unwrap_or_default();
    let picked = area.and_then(|r| monitor_of(&monitors, &r).cloned());
    // before the countdown, which then shows above it
    if let (Some(r), Some(monitor)) = (area, &picked)
        && let Err(e) = open_outline(app, r, monitor)
    {
        log::warn!("timed capture: no outline shown: {}", e.message);
    }
    if let Some(monitor) = picked.or_else(|| monitor_here(app, window)) {
        let rect = countdown_rect(area, &monitor);
        let script = format!("window.__scCountdownUntil = {};", until.as_millis());
        if let Err(e) = studio_window(
            app,
            COUNTDOWN_LABEL,
            "Countdown",
            rect,
            false,
            true,
            Some(&script),
        ) {
            log::warn!("timed capture: no countdown shown: {}", e.message);
        }
    }
    // not the pickers' Escape: that one would first take away the last area they offered
    let escape = on_key(app, "Escape", move |_| cancel.store(true, Ordering::SeqCst));
    Countdown {
        app: app.clone(),
        area,
        escape: escape.then(|| PickerKeys(vec!["Escape"])),
    }
}

/// The camera bubble's window at first: bottom left of `area`, the circle `BUBBLE_MARGIN` from the corner, the
/// window `BUBBLE_SLACK` larger on every side; kept inside the area.
fn bubble_rect(area: PhysRect) -> PhysRect {
    let s = area.scale;
    let side = (BUBBLE + 2.0 * BUBBLE_SLACK) * s;
    let inset = (BUBBLE_MARGIN - BUBBLE_SLACK) * s;
    let x = (area.x + inset).min(area.x + area.w - side).max(area.x);
    let y = (area.y + area.h - inset - side)
        .min(area.y + area.h - side)
        .max(area.y);
    PhysRect {
        x,
        y,
        w: side,
        h: side,
        scale: s,
    }
}

fn open_camera(app: &AppHandle, area: PhysRect) -> Result<(), CmdError> {
    // not focusable: the bubble never takes the keyboard (it is moved and resized with the pointer)
    studio_window(
        app,
        CAMERA_LABEL,
        "Camera",
        bubble_rect(area),
        false,
        false,
        None,
    )
    .map(|_| ())
}

/// Sets what `studio_info` answers for a recording of `area` that starts with `options`. Runs before any studio window
/// opens: the bar reads it only once, when its page starts, so the camera already counts as open here.
fn set_studio(
    state: &RecordState,
    area: PhysRect,
    options: &RecordOptions,
    extras: Option<Arc<Extras>>,
) {
    let caps = sc_capture::capabilities();
    let info = StudioInfo {
        area: area.logical(),
        scale: area.scale,
        audio: options.audio,
        can_audio: caps.video_audio,
        mic_device: options.mic_device.clone(),
        system_audio: options.system_audio,
        can_system_audio: caps.video_system_audio,
        camera: options.camera,
        pointer: if caps.video_hide_pointer {
            options.pointer
        } else {
            Pointer::Normal
        },
        can_hide_pointer: caps.video_hide_pointer,
        composited: extras.is_some(),
    };
    if let Some(e) = &extras {
        e.window(area.w, area.h, area.scale);
    }
    if let Ok(mut s) = state.studio.lock() {
        *s = Some(Studio {
            info,
            area,
            camera_full: false,
            extras,
            moved: None,
            bubble: None,
        });
    }
}

/// Opens the studio windows over the recorded `area` (after [`set_studio`]): the drawing overlay (clicks go through it
/// until drawing is turned on), then the camera bubble above it.
fn open_studio(
    app: &AppHandle,
    state: &RecordState,
    area: PhysRect,
    camera: bool,
) -> Result<(), CmdError> {
    let draw = studio_window(app, DRAW_LABEL, "Drawing", area, false, false, None)?;
    let _ = draw.set_ignore_cursor_events(true);
    // the selection's handles and the drawing mode's frame: on screen, not in the video, never in the way of a click
    let ui = studio_window(app, UI_LABEL, "Selection", area, false, true, None)?;
    let _ = ui.set_ignore_cursor_events(true);
    // macOS draws the big pointer itself (the system pointer, scaled); elsewhere the overlay draws it
    if sc_capture::capabilities().video_hide_pointer && !sc_capture::record::system_big_pointer() {
        follow_pointer(app.clone(), &draw, state.pointer.clone());
    }
    if camera && let Err(e) = open_camera(app, area) {
        log::warn!("camera bubble: {}", e.message);
        if let Ok(mut s) = state.studio.lock()
            && let Some(st) = s.as_mut()
        {
            st.info.camera = false;
        }
    }
    order_studio(app, false);
    crate::shortcuts::set_studio_shortcut(app, true);
    Ok(())
}

/// The studio of a recording that follows a window.
struct Follow {
    id: u64,
    /// Where the window was last seen.
    last: Rect,
    /// Its size changed then.
    resized: Instant,
    hidden: bool,
}

/// `start + size` kept inside `from .. from + room` (at `from` when it does not fit).
fn inside(start: f64, size: f64, from: f64, room: f64) -> f64 {
    start.min(from + room - size).max(from)
}

/// The camera bubble at `bubble` after its window went from `old` to `new`: it moves along, and stays inside.
fn bubble_along(bubble: Rect, old: Rect, new: Rect) -> Rect {
    Rect {
        x: inside(bubble.x + new.x - old.x, bubble.w, new.x, new.w),
        y: inside(bubble.y + new.y - old.y, bubble.h, new.y, new.h),
        ..bubble
    }
}

impl Follow {
    fn new(id: u64, rect: Rect) -> Self {
        Self {
            id,
            last: rect,
            resized: Instant::now(),
            hidden: false,
        }
    }

    /// Where the window is now; the studio goes there.
    fn look(&mut self, app: &AppHandle) -> WindowNow {
        let now = follow::now(self.id);
        match now {
            WindowNow::Shown(r) => {
                if self.hidden {
                    self.hidden = false;
                    show_studio(app, true);
                }
                if r != self.last {
                    if (r.w, r.h) != (self.last.w, self.last.h) {
                        self.resized = Instant::now();
                    }
                    move_studio(app, self.last, r);
                    self.last = r;
                }
            }
            WindowNow::Hidden if !self.hidden => {
                self.hidden = true;
                show_studio(app, false);
            }
            WindowNow::Hidden | WindowNow::Gone => {}
        }
        now
    }

    /// The window is not being resized.
    fn steady(&self) -> bool {
        self.resized.elapsed() >= STEADY
    }
}

/// Hides the studio's windows (not the bar) with the followed window, or shows them again.
fn show_studio(app: &AppHandle, on: bool) {
    for w in [DRAW_LABEL, CAMERA_LABEL, UI_LABEL]
        .iter()
        .filter_map(|l| app.get_webview_window(l))
    {
        let _ = if on { w.show() } else { w.hide() };
    }
    if on && let Some(state) = app.try_state::<RecordState>() {
        order_studio(app, camera_full(&state));
    }
}

/// The followed window went from `old` to `new` (desktop units): the drawings keep their place in it, the camera bubble
/// too, and the bar goes to its screen when that is another one. The pages are told (`studio-area`).
fn move_studio(app: &AppHandle, old: Rect, new: Rect) {
    let monitors = app.available_monitors().unwrap_or_default();
    let Some(monitor) = monitor_of(&monitors, &new) else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = from_units(new, scale);
    let state = app.state::<RecordState>();
    let full = camera_full(&state);
    let size = (old.w, old.h) != (new.w, new.h);
    for label in [DRAW_LABEL, UI_LABEL] {
        if let Some(w) = app.get_webview_window(label) {
            place(&w, area, size);
        }
    }
    if let Some(w) = app.get_webview_window(CAMERA_LABEL) {
        if full {
            place(&w, area, size);
        } else if let (Ok(p), Ok(s), Ok(own)) =
            (w.outer_position(), w.inner_size(), w.scale_factor())
        {
            let bubble = PhysRect {
                x: f64::from(p.x),
                y: f64::from(p.y),
                w: f64::from(s.width),
                h: f64::from(s.height),
                scale: own,
            };
            let to = bubble_along(bubble.units(), old, new);
            place(&w, from_units(to, scale), false);
        }
    }
    let other_screen =
        monitor_of(&monitors, &old).is_some_and(|m| m.position() != monitor.position());
    if other_screen
        && let Some(bar) = app.get_webview_window(BAR_LABEL)
        && let (Ok(s), Ok(own)) = (bar.inner_size(), bar.scale_factor())
    {
        let own = own.max(0.1);
        let size = (f64::from(s.width) / own, f64::from(s.height) / own);
        place(&bar, bar_rect(&monitor_rect(monitor), area, size), false);
    }
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.area = area;
        st.info.area = area.logical();
        st.info.scale = scale;
        st.moved = Some(Instant::now());
        if let Some(e) = &st.extras {
            e.window(area.w, area.h, scale);
        }
    }
    let _ = app.emit("studio-area", area.logical());
}

/// The studio shortcut ([`crate::shortcuts::STUDIO_DRAW_SHORTCUT`]) was pressed: the bar, which owns the drawing
/// mode, switches it (`studio-toggle-draw`).
pub fn toggle_studio_draw(app: &AppHandle) {
    let _ = app.emit_to(BAR_LABEL, "studio-toggle-draw", ());
}

/// Sends the pointer's place to the drawing overlay (`studio-pointer`, a [`PointerAt`] or `null` outside it or
/// when the pointer is not big) about 60 times a second while the overlay is open, when it changed.
fn follow_pointer(app: AppHandle, draw: &WebviewWindow, mode: Arc<Mutex<Pointer>>) {
    let (Ok(origin), Ok(size), Ok(scale)) = (
        draw.inner_position(),
        draw.inner_size(),
        draw.scale_factor(),
    ) else {
        return;
    };
    let scale = scale.max(0.1);
    // the window in CSS pixels (macOS: points, global); elsewhere physical pixels divided by its scale
    let (w, h) = (
        f64::from(size.width) / scale,
        f64::from(size.height) / scale,
    );
    let (ox, oy) = (f64::from(origin.x) / scale, f64::from(origin.y) / scale);
    let ps = if cfg!(target_os = "macos") {
        pointer_scale(&app)
    } else {
        scale
    };
    std::thread::spawn(move || {
        let mut last: Option<Option<PointerAt>> = None;
        while app.get_webview_window(DRAW_LABEL).is_some() {
            let big = mode.lock().is_ok_and(|m| *m == Pointer::Big);
            // over a followed window the overlay goes where the window goes
            let followed = app.state::<RecordState>().studio.lock().ok().and_then(|s| {
                let s = s.as_ref()?;
                Some((s.extras.clone()?, s.area))
            });
            let at = if big {
                app.cursor_position().ok().and_then(|p| match &followed {
                    Some((_, a)) => {
                        let s = a.scale.max(0.1);
                        pointer_in(p.x / s, p.y / s, (a.x / s, a.y / s), (a.w / s, a.h / s))
                    }
                    None => pointer_in(p.x / ps, p.y / ps, (ox, oy), (w, h)),
                })
            } else {
                None
            };
            if last != Some(at) {
                if let Some((extras, _)) = &followed {
                    extras.pointer(at.map(|p| (p.x, p.y)));
                }
                let _ = app.emit_to(DRAW_LABEL, "studio-pointer", at);
                last = Some(at);
            }
            std::thread::sleep(POINTER_POLL);
        }
    });
}

/// The desktop point `(x, y)` in a window at `origin` of size `size`, all in the same units (CSS pixels).
fn pointer_in(x: f64, y: f64, origin: (f64, f64), size: (f64, f64)) -> Option<PointerAt> {
    let (cx, cy) = (x - origin.0, y - origin.1);
    (cx >= 0.0 && cy >= 0.0 && cx < size.0 && cy < size.1).then_some(PointerAt { x: cx, y: cy })
}

/// Stacks the studio windows, bottom to top: the drawings, then the camera bubble (or the camera under the drawings
/// when it fills the area), the selection's handles (`rec-ui`), the bar always on top. They share the always-on-top level, where the window ordered
/// front last wins; focusing the drawing overlay brings it to the front, so this runs again after that.
fn order_studio(app: &AppHandle, camera_full: bool) {
    let mut labels = vec![DRAW_LABEL, CAMERA_LABEL];
    if camera_full {
        labels.reverse();
    }
    labels.push(UI_LABEL);
    labels.push(BAR_LABEL);
    let windows: Vec<WebviewWindow> = labels
        .iter()
        .filter_map(|l| app.get_webview_window(l))
        .collect();
    #[cfg(target_os = "macos")]
    {
        let _ = app.run_on_main_thread(move || {
            use objc2_app_kit::NSWindow;
            for w in &windows {
                let Ok(ptr) = w.ns_window() else { continue };
                if ptr.is_null() {
                    continue;
                }
                // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
                let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
                ns.orderFrontRegardless();
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    for w in &windows {
        // re-applying topmost moves the window to the top of the topmost band
        let _ = w.set_always_on_top(true);
    }
}

fn camera_full(state: &RecordState) -> bool {
    state
        .studio
        .lock()
        .ok()
        .and_then(|s| s.as_ref().map(|s| s.camera_full))
        .unwrap_or(false)
}

/// The camera bubble went fullscreen (it then sits under the drawings) or back to a bubble.
#[tauri::command]
pub fn studio_camera_full(app: AppHandle, state: tauri::State<'_, RecordState>, full: bool) {
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.camera_full = full;
    }
    order_studio(&app, full);
}

fn close_studio(app: &AppHandle) {
    crate::shortcuts::set_studio_shortcut(app, false);
    close(app, UI_LABEL);
    close(app, CAMERA_LABEL);
    close(app, DRAW_LABEL);
}

fn close(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.destroy();
    }
}

/// Where a new recording is saved: `<Videos>/SkitchCraft/Screen Recording <time>.<ext>`, never over a file.
fn destination(app: &AppHandle) -> PathBuf {
    let base = sandbox_movies()
        .ok_or(())
        .or_else(|_| app.path().video_dir())
        .or_else(|_| app.path().home_dir())
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("SkitchCraft");
    let stem = format!("Screen Recording {}", sc_capture::local_timestamp());
    let ext = sc_capture::record::extension();
    let mut path = base.join(format!("{stem}.{ext}"));
    let mut n = 2;
    while path.exists() {
        path = base.join(format!("{stem} ({n}).{ext}"));
        n += 1;
    }
    path
}

/// The user's real `~/Movies` in the App Sandbox (the entitlement `assets.movies.read-write` opens it), where the
/// home folder the app sees is its container (`~/Library/Containers/<id>/Data`), hidden from the user. `None`
/// outside the sandbox.
fn sandbox_movies() -> Option<PathBuf> {
    if !crate::bookmarks::sandboxed() {
        return None;
    }
    let home = std::env::var_os("HOME")?;
    real_home(std::path::Path::new(&home)).map(|h| h.join("Movies"))
}

/// The home folder that holds the sandbox container `home` (`None` when `home` is not a container).
fn real_home(home: &std::path::Path) -> Option<PathBuf> {
    let s = home.to_str()?;
    let i = s.find("/Library/Containers/")?;
    Some(PathBuf::from(&s[..i]))
}

/// The index in `screens` of the monitor under the pointer.
fn pointer_monitor(app: &AppHandle, screens: &[PhysRect]) -> Option<usize> {
    let p = app.cursor_position().ok()?;
    let m = app.monitor_from_point(p.x, p.y).ok()??;
    let r = monitor_rect(&m);
    screens.iter().position(|s| *s == r)
}

/// Waits for the overlay's answer, polling `cancel` and calling `tick` meanwhile.
fn wait_pick<T>(rx: Receiver<Option<T>>, cancel: &AtomicBool, mut tick: impl FnMut()) -> Option<T> {
    loop {
        if cancel.load(Ordering::SeqCst) {
            return None;
        }
        tick();
        match rx.recv_timeout(PICK_POLL) {
            Ok(v) => return v,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return None,
        }
    }
}

fn restore(window: &WebviewWindow, hidden: bool) {
    if hidden {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Records the screen until stopped. Resolves with the saved video's path; `Ok(None)` when the area picker was
/// dismissed or the recording discarded.
#[tauri::command]
pub async fn record_screen(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
    mode: CaptureMode,
    hide_window: bool,
    options: Option<RecordOptions>,
    sized: Option<SizedRecord>,
) -> Result<Option<String>, CmdError> {
    let options = options.unwrap_or_default();
    if sized.is_some() && !sc_capture::sized::available() {
        return Err(CmdError::new(
            "unavailable",
            "windows cannot be resized here",
        ));
    }
    if mode == CaptureMode::Window && !sc_capture::window_list::available() {
        return Err(CmdError::new(
            "unavailable",
            "window recording is not available here",
        ));
    }
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err(CmdError::new("busy", "a recording is already in progress"));
    }
    let _reset = Reset(&state);
    state.stop.store(false, Ordering::SeqCst);
    state.cancel.store(false, Ordering::SeqCst);
    let cancel = state.cancel.clone();
    let stop = state.stop.clone();
    let monitor = monitor_here(&app, &window)
        .ok_or_else(|| CmdError::new("unavailable", "no screen found"))?;
    let screen = monitor_rect(&monitor);
    // a window chosen by name is looked up while this one is still in front (Linux knows the asking window by that)
    let listed = match sized.and_then(|s| s.id) {
        Some(id) => Some(crate::capture::listed_window(&window, id).await?),
        None => None,
    };
    // started from another app by a record shortcut: the window stayed hidden, and shows the saved video
    let was_hidden = !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false);
    if let Ok(mut h) = state.hidden.lock() {
        *h = hide_window.then(|| window.label().to_owned());
    }
    if hide_window {
        let _ = window.hide();
        // the pickers open at once, over the window while it finishes hiding (they wait for it after the pick); a
        // recording that starts without a pick waits now, so the window is not in it
        if listed.is_some() || !picks_on_overlays(&app, mode) {
            pause(HIDE_DELAY).await;
        }
    }
    // macOS: a regular app's windows cannot show over another app's full-screen Space (activating the app switches
    // back to the desktop); an accessory app's all-Spaces windows can. The Dock icon comes back at the end.
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    // the window made its size, to give it back at the end whatever happens
    let mut resized: Option<SizedWindow> = None;
    let result = async {
        if let Some(s) = sized {
            let target = match listed {
                Some(target) => target,
                None => {
                    let size = (s.width, s.height);
                    let title = "Record a window";
                    let Some(id) = pick_sized_window(&app, &monitor, title, size, &cancel).await?
                    else {
                        return Ok(None);
                    };
                    let hidden = hide_window.then(|| window.label().to_owned());
                    crate::capture::window_on_screen(&app, hidden, id).await?
                }
            };
            resized = Some(size_window(&app, target, s).await?);
        }
        let preset = resized.as_ref().map(|s| (s.rect, s.screen));
        run(
            &app, &state, mode, options, &monitor, screen, preset, cancel, stop,
        )
        .await
    }
    .await;
    close_overlays(&app, REGION_PREFIX);
    close_overlays(&app, SCREEN_PREFIX);
    close(&app, BAR_LABEL);
    close_studio(&app);
    // the Dock icon comes back, unless the app lives in the menu bar alone now (tray.rs)
    crate::tray::sync_dock(&app);
    sc_capture::record::big_pointer(false);
    if let Some(s) = resized.filter(|s| s.restore) {
        let _ = blocking(move || {
            s.resized.restore(&*s.resizer);
            Ok(())
        })
        .await;
    }
    restore(
        &window,
        hide_window || (was_hidden && matches!(result, Ok(Some(_)))),
    );
    result
}

/// Lets the user click, on the region overlays, the window that is then made `size` pixels. Its id; `None` when
/// dismissed. The overlays have left the screen when it returns.
async fn pick_sized_window(
    app: &AppHandle,
    here: &tauri::Monitor,
    title: &str,
    size: (u32, u32),
    cancel: &Arc<AtomicBool>,
) -> Result<Option<u64>, CmdError> {
    let state = app.state::<RecordState>();
    if let Ok(mut s) = state.sized.lock() {
        *s = Some(size);
    }
    state.window_pick.store(true, Ordering::SeqCst);
    let mut monitors = app.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        monitors.push(here.clone());
    }
    let picked = pick(
        app,
        &state.picked,
        REGION_PREFIX,
        title,
        &monitors,
        here,
        cancel,
    )
    .await?
    .and_then(|p| p.window);
    if picked.is_some() {
        pause(HIDE_DELAY).await;
    }
    Ok(picked)
}

/// Whether the area is picked on this app's overlays before recording (a region, a window, or one of several screens).
fn picks_on_overlays(app: &AppHandle, mode: CaptureMode) -> bool {
    sc_capture::record::rect_from_app()
        && (mode != CaptureMode::Screen || app.available_monitors().is_ok_and(|m| m.len() > 1))
}

/// Run in each helper window before its page loads: marks it `rec-window` at once, so the page stays transparent
/// instead of showing the app's opaque background until its code has loaded.
const HELPER_SCRIPT: &str = "(function () {
  var mark = function () { var d = document.documentElement; if (!d) return false; d.classList.add('rec-window'); return true; };
  if (!mark()) new MutationObserver(function (_, o) { if (mark()) o.disconnect(); }).observe(document, { childList: true });
})();";
/// The same for a picker overlay, which also dims the screen at once (`rec-dim`), the way the picker does once its
/// code has loaded (the page then takes the dimming over), so the picker shows the moment it opens.
const PICKER_SCRIPT: &str = "(function () {
  var mark = function () { var d = document.documentElement; if (!d) return false; d.classList.add('rec-window', 'rec-dim'); return true; };
  if (!mark()) new MutationObserver(function (_, o) { if (mark()) o.disconnect(); }).observe(document, { childList: true });
})();";

#[allow(clippy::too_many_arguments)]
async fn run(
    app: &AppHandle,
    state: &RecordState,
    mode: CaptureMode,
    options: RecordOptions,
    monitor: &tauri::Monitor,
    screen: PhysRect,
    preset: Option<(PhysRect, PhysRect)>,
    cancel: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
) -> Result<Option<String>, CmdError> {
    // 1. the area, and the monitor that shows the control bar
    let mut screen = screen;
    let mut monitors = app.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        monitors.push(monitor.clone());
    }
    let (area, rect) = if let Some((r, s)) = preset {
        // "Record sized window": the window, made its size
        screen = s;
        (r.to_area(), Some(r))
    } else if !sc_capture::record::rect_from_app() {
        (Area::Pick(mode), None)
    } else if mode == CaptureMode::Screen {
        if monitors.len() > 1 {
            let picked = pick(
                app,
                &state.screen_picked,
                SCREEN_PREFIX,
                "Record a screen",
                &monitors,
                monitor,
                &cancel,
            )
            .await?;
            let Some(m) = picked.and_then(|i| monitors.get(i)) else {
                return Ok(None);
            };
            screen = monitor_rect(m);
            pause(HIDE_DELAY).await;
        }
        (screen.to_area(), Some(screen))
    } else {
        // a window is picked on the region overlays (a click on it), then followed, or recorded as its rectangle
        state
            .window_pick
            .store(mode == CaptureMode::Window, Ordering::SeqCst);
        let picked = pick(
            app,
            &state.picked,
            REGION_PREFIX,
            if mode == CaptureMode::Window {
                "Record a window"
            } else {
                "Record a region"
            },
            &monitors,
            monitor,
            &cancel,
        )
        .await?;
        let Some((m, r, id)) = picked
            .filter(OverlayPick::is_real)
            .and_then(|p| Some((monitors.get(p.screen)?, p.rect, p.window)))
        else {
            return Ok(None);
        };
        screen = monitor_rect(m);
        pause(HIDE_DELAY).await;
        let area = match id {
            Some(id) => Area::Window {
                id,
                rect: r.units(),
            },
            None => r.to_area(),
        };
        (area, Some(r))
    };
    // 2. the recorder
    // ready but paused: the user starts it from the bar when ready
    let c = cancel.clone();
    let mut options = options;
    let pointer = recorder_shows_pointer(options.pointer);
    // a microphone picked for an earlier recording may be gone: the default input then
    if let Some(id) = options.mic_device.take() {
        options.mic_device = blocking(move || {
            let listed = sc_capture::record::audio_inputs()
                .into_iter()
                .any(|i| i.id == id);
            Ok(listed.then_some(id))
        })
        .await?;
    }
    let audio = Audio {
        mic: options.audio,
        system: options.system_audio,
        mic_device: options.mic_device.clone(),
    };
    let rec = blocking(move || {
        sc_capture::record::start(area, audio, pointer, true, &c).map_err(capture_error)
    })
    .await;
    let Some(mut rec) = (match rec {
        Err(e) if e.code == "cancelled" => return Ok(None),
        r => r?,
    }) else {
        return Ok(None);
    };
    state.pause.store(true, Ordering::SeqCst);
    state.audio.store(options.audio, Ordering::SeqCst);
    if let Ok(mut d) = state.mic_device.lock() {
        d.clone_from(&options.mic_device);
    }
    state
        .system_audio
        .store(options.system_audio, Ordering::SeqCst);
    if let Ok(mut p) = state.pointer.lock() {
        *p = options.pointer;
    }
    if let Ok(mut c) = state.clock.lock() {
        *c = Some(Clock {
            phase: Phase::Paused,
            recorded: Duration::ZERO,
            window_closed: false,
            drawn: None,
            extras_lost: false,
            since: None,
            can_pause: sc_capture::record::can_pause(),
        });
    }
    state.active.store(true, Ordering::SeqCst);
    // the recorder sees a followed window alone: the camera and the drawings are drawn on its video at the end
    let extras = rec.followed().map(|_| Arc::new(Extras::new(rec.folder())));
    // the system picker (Wayland) does not tell the area: the studio covers the screen
    let studio_area = rect.unwrap_or(screen);
    set_studio(state, studio_area, &options, extras.clone());
    if let Err(e) = open_bar(app, &screen, rect) {
        log::warn!("recording bar: {}", e.message);
    }
    if let Err(e) = open_studio(app, state, studio_area, options.camera) {
        log::warn!("recording studio: {}", e.message);
    }
    // 3. until stopped; a pause ends the recorder's segment, resuming starts a new one
    let dest = destination(app);
    let saved = dest.clone();
    let (app, clock, pause, mic, mic_device, system, pointer_mode) = (
        app.clone(),
        state.clock.clone(),
        state.pause.clone(),
        state.audio.clone(),
        state.mic_device.clone(),
        state.system_audio.clone(),
        state.pointer.clone(),
    );
    blocking(move || {
        let mut big_now = false;
        let mut followed = rec
            .followed()
            .zip(rect)
            .map(|(id, r)| Follow::new(id, r.units()));
        // starts that failed in a row, and recorders that ended for no reason seen on the window
        let (mut failed, mut exits) = (0, 0);
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Ok(None);
            }
            if stop.load(Ordering::SeqCst) {
                break;
            }
            // the followed window: the studio goes along
            let now = followed.as_mut().map(|f| f.look(&app));
            if now == Some(WindowNow::Gone) {
                if let Err(e) = rec.pause() {
                    log::warn!("the end of the closed window's recording: {e}");
                }
                close_with_window(&clock);
                break;
            }
            let waits = match (&now, &followed) {
                (Some(now), Some(f)) => {
                    window_waits(rec.is_paused(), now, rec.outgrown(now), f.steady())
                }
                _ => false,
            };
            // the sound switches: from the next segment; a running segment ends and the next one starts at once
            let mic_on = mic.load(Ordering::SeqCst);
            let wanted = Audio {
                mic: mic_on,
                system: system.load(Ordering::SeqCst),
                // another microphone while it is off does not restart the segment: it is taken once turned on
                mic_device: if mic_on {
                    mic_device.lock().ok().and_then(|d| d.clone())
                } else {
                    rec.audio().mic_device
                },
            };
            let mode = pointer_mode.lock().map_or(Pointer::Normal, |m| *m);
            // macOS: the system pointer is scaled at once (the recorder captures it as drawn)
            if sc_capture::record::system_big_pointer() && (mode == Pointer::Big) != big_now {
                big_now = mode == Pointer::Big;
                if !sc_capture::record::big_pointer(big_now) {
                    log::warn!("the pointer cannot be made bigger");
                }
            }
            let show_pointer = recorder_shows_pointer(mode);
            let changed = wanted != rec.audio() || show_pointer != rec.pointer();
            // a segment that must end for the window ends first (below)
            if changed && (rec.is_paused() || !waits) {
                let running = !rec.is_paused();
                if running {
                    rec.pause().map_err(capture_error)?;
                }
                if let Err(e) = rec.set_audio(wanted) {
                    log::warn!("sound: {e}");
                    let kept = rec.audio();
                    mic.store(kept.mic, Ordering::SeqCst);
                    system.store(kept.system, Ordering::SeqCst);
                    if let Ok(mut d) = mic_device.lock() {
                        *d = kept.mic_device;
                    }
                }
                if let Err(e) = rec.set_pointer(show_pointer) {
                    log::warn!("pointer: {e}");
                    if let Ok(mut m) = pointer_mode.lock() {
                        *m = Pointer::Normal;
                    }
                }
                if running && let Err(e) = rec.resume() {
                    log::warn!("recording could not resume: {e}");
                    if followed.is_none() {
                        break;
                    }
                    // the window changed just then: tried again below
                    rec.drop_failed();
                }
            }
            let paused = waits || pause.load(Ordering::SeqCst);
            if paused && !rec.is_paused() {
                set_phase(&app, &clock, Phase::Pausing);
                rec.pause().map_err(capture_error)?;
                set_phase(&app, &clock, Phase::Paused);
            } else if !paused && rec.is_paused() {
                set_phase(&app, &clock, Phase::Resuming);
                if let Err(e) = rec.resume() {
                    log::warn!("recording could not resume: {e}");
                    // the followed window changed just then: once more when it is steady
                    if followed.is_some() {
                        rec.drop_failed();
                        failed += 1;
                        if failed < RESUME_TRIES {
                            std::thread::sleep(STEADY);
                            continue;
                        }
                    }
                    // keep what was recorded so far
                    break;
                }
                failed = 0;
                set_phase(&app, &clock, Phase::Recording);
            }
            if rec.has_exited() {
                // the followed window was closed, hidden or made smaller under the recorder: its segment is good, and
                // the next turn sees what became of the window
                if let Some(f) = &followed {
                    let now = follow::now(f.id);
                    let its_fault = now == WindowNow::Gone || rec.outgrown(&now);
                    exits += u32::from(!its_fault);
                    if exits < RESUME_TRIES {
                        if let Err(e) = rec.pause() {
                            log::warn!("a part of the window's recording is lost: {e}");
                        }
                        continue;
                    }
                }
                return Err(capture_error(rec.failure("stopped recording")));
            }
            std::thread::sleep(if followed.is_some() {
                FOLLOW_POLL
            } else {
                POLL
            });
        }
        // stopped before anything was recorded: nothing to save
        if rec.is_empty() {
            return Ok(None);
        }
        set_phase(&app, &clock, Phase::Stopping);
        if let Some(extras) = extras.filter(|e| e.any()) {
            // the rest takes a while: the screen is free again
            close_studio(&app);
            rec.pause().map_err(capture_error)?;
            if let Err(e) = draw_extras(&app, &clock, &mut rec, &extras) {
                log::warn!("the camera and the drawings are not in the video: {e}");
                tell_clock(&app, &clock, |c| c.extras_lost = true);
            }
        }
        rec.finish(
            &dest,
            |parts, d| sc_engine::concat_videos(parts, d).map_err(|e| e.to_string()),
            |v, d, c| sc_engine::crop_video(v, d, (c.x, c.y, c.w, c.h)).map_err(|e| e.to_string()),
        )
        .map_err(capture_error)?;
        Ok(Some(()))
    })
    .await
    .map(|done| done.map(|()| saved.to_string_lossy().into_owned()))
}

/// Pictures a second of a video that the extras are drawn on (the recorder's).
const DRAWN_FPS: f64 = if cfg!(target_os = "macos") {
    60.0
} else {
    30.0
};

/// Draws what the studio showed over the followed window on the recording's finished parts, and tells how far it is.
fn draw_extras(
    app: &AppHandle,
    clock: &Mutex<Option<Clock>>,
    rec: &mut sc_capture::record::Recording,
    extras: &Extras,
) -> Result<(), String> {
    let state = app.state::<Arc<AppState>>();
    let mut painter = extras.painter(state.fonts());
    let parts = rec.segments().max(1) as f32;
    let mut told = None;
    rec.rewrite(|n, part, take, out| {
        let start = take.started.ok_or("the start of a part is not known")?;
        let mut paint = |i: usize, mut img: sc_engine::RgbaImage| {
            let at = Duration::from_secs_f64(i as f64 / DRAWN_FPS);
            painter
                .paint(&mut img, start + at, shown_at(&take.shown, at))
                .map_err(sc_engine::EngineError::Encode)?;
            Ok(img)
        };
        let mut progress = |done: f32| {
            let percent = ((n as f32 + done) / parts * 100.0) as u8;
            if told != Some(percent) {
                told = Some(percent);
                tell_clock(app, clock, |c| c.drawn = Some(percent.min(100)));
            }
            true
        };
        sc_engine::rewrite_video_at(part, out, DRAWN_FPS, &mut paint, &mut progress)
            .map_err(|e| e.to_string())
    })
}

/// Where the window is in the frame at `at` of a segment ([`sc_capture::record::Take::shown`]). The time of a frame is
/// rounded to the steady rate: half a frame early counts.
fn shown_at(shown: &[(Duration, Rect)], at: Duration) -> Option<Rect> {
    let at = at + Duration::from_secs_f64(0.5 / DRAWN_FPS);
    let n = shown.partition_point(|(t, _)| *t <= at);
    shown.get(n.saturating_sub(1)).map(|(_, r)| *r)
}

/// Whether the recording must wait for the window it follows, `now`. Running: when the recorder cannot go on with it
/// (`outgrown`). Paused: until the window shows (nothing to start with otherwise) and keeps its size (`steady`).
fn window_waits(paused: bool, now: &WindowNow, outgrown: bool, steady: bool) -> bool {
    if paused {
        *now == WindowNow::Hidden || !steady
    } else {
        outgrown
    }
}

/// Marks the recording as ended by the followed window, which was closed: the main window says so.
fn close_with_window(clock: &Mutex<Option<Clock>>) {
    if let Ok(mut c) = clock.lock()
        && let Some(c) = c.as_mut()
    {
        c.window_closed = true;
    }
}

/// True when the recorder must draw the pointer for `mode`: Normal; Big too where the system draws it big (macOS);
/// and always where it cannot be left out.
fn recorder_shows_pointer(mode: Pointer) -> bool {
    let shown = match mode {
        Pointer::Normal => true,
        Pointer::Big => sc_capture::record::system_big_pointer(),
        Pointer::Hidden => false,
    };
    shown || !sc_capture::record::can_hide_pointer()
}

/// Sleeps without holding an async worker.
async fn pause(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

/// Label of the scrolling capture's panel (the picture so far, Done, Cancel), beside the area.
pub const SCROLL_PANEL_LABEL: &str = "rec-scroll";
/// Label of the scrolling capture's frame: a border just outside the area, that clicks and the wheel go through.
pub const SCROLL_FRAME_LABEL: &str = "rec-scroll-frame";
/// Size of the scrolling capture's panel (points; the height is kept inside the screen).
const SCROLL_PANEL: (f64, f64) = (216.0, 440.0);
/// The frame (a timed capture's outline too) is drawn this far outside the area (points), so the grabs never show it.
const SCROLL_FRAME_MARGIN: f64 = 4.0;
/// Room between the frame and the panel (points).
const SCROLL_PANEL_GAP: f64 = 12.0;

/// Opens the windows of a scrolling capture around `area` (desktop units): the frame and, beside the area on its
/// screen (right, else left, else over its right edge), the panel. Neither takes the keyboard from the app that is
/// scrolled, and both are left out of screenshots where macOS allows it.
pub(crate) fn open_scroll_windows(app: &AppHandle, area: Rect) -> Result<(), CmdError> {
    let monitors = app.available_monitors().unwrap_or_default();
    let monitor = monitor_of(&monitors, &area)
        .cloned()
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or_else(|| CmdError::new("unavailable", "no screen found"))?;
    let scale = monitor.scale_factor();
    let work = work_rect(&monitor).units();
    let frame = framed(area);
    let f = studio_window(
        app,
        SCROLL_FRAME_LABEL,
        "Scrolling capture frame",
        from_units(frame, scale),
        false,
        true,
        None,
    )?;
    let _ = f.set_ignore_cursor_events(true);
    let (pw, ph) = (SCROLL_PANEL.0, SCROLL_PANEL.1.min(work.h - 16.0));
    let right = frame.x + frame.w + SCROLL_PANEL_GAP;
    let left = frame.x - SCROLL_PANEL_GAP - pw;
    let x = if right + pw <= work.x + work.w {
        right
    } else if left >= work.x {
        left
    } else {
        work.x + work.w - pw - 8.0
    };
    let y = area
        .y
        .clamp(work.y + 8.0, (work.y + work.h - ph - 8.0).max(work.y + 8.0));
    studio_window(
        app,
        SCROLL_PANEL_LABEL,
        "Scrolling capture",
        from_units(Rect { x, y, w: pw, h: ph }, scale),
        false,
        true,
        None,
    )?;
    Ok(())
}

/// Closes the windows of a scrolling capture.
pub(crate) fn close_scroll_windows(app: &AppHandle) {
    close(app, SCROLL_PANEL_LABEL);
    close(app, SCROLL_FRAME_LABEL);
}

impl OverlayPick {
    /// Big enough to be one.
    fn is_real(&self) -> bool {
        self.rect.w >= 2.0 && self.rect.h >= 2.0
    }
}

/// The picker overlays open for a screenshot. They share the recording's: neither starts while the other is on.
/// Dropped, it closes them and frees them for the next one.
pub struct Picking(AppHandle);

impl Picking {
    /// `None` while a recording is set up or runs. `hidden`: the label of the window that hides for the capture (not
    /// offered as a window).
    pub fn begin(app: &AppHandle, hidden: Option<&str>) -> Option<Self> {
        let state = app.try_state::<RecordState>()?;
        if state.busy.swap(true, Ordering::SeqCst) {
            return None;
        }
        if let Ok(mut h) = state.hidden.lock() {
            *h = hidden.map(str::to_owned);
        }
        // over another app's full-screen Space: see `record_screen`
        #[cfg(target_os = "macos")]
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
        Some(Self(app.clone()))
    }

    /// Lets the user pick what `mode` says: click a screen, or drag an area (or take `last` again when its screen is
    /// still there) or click a window, Space going from one to the other. `None` when dismissed. The overlays have left
    /// the screen when it returns. `scroll`: the area is for a scrolling capture (a region, with no switch to a window).
    pub async fn pick(
        &self,
        window: &WebviewWindow,
        mode: CaptureMode,
        last: Option<RegionPick>,
        scroll: bool,
        cancel: &Arc<AtomicBool>,
    ) -> Result<Option<Picked>, CmdError> {
        let app = &self.0;
        let state = app.state::<RecordState>();
        let here = monitor_here(app, window)
            .ok_or_else(|| CmdError::new("unavailable", "no screen found"))?;
        let mut monitors = app.available_monitors().unwrap_or_default();
        if monitors.is_empty() {
            monitors.push(here.clone());
        }
        let screens: Vec<PhysRect> = monitors.iter().map(monitor_rect).collect();
        if let Ok(mut r) = state.region.lock() {
            *r = Some(RegionOffer {
                last: last.and_then(|l| still_on_screen(&l, &screens)),
                screen: last.map(|l| l.screen),
                scroll,
            });
        }
        state
            .window_pick
            .store(mode == CaptureMode::Window, Ordering::SeqCst);
        let picked = if mode == CaptureMode::Screen {
            pick(
                app,
                &state.screen_picked,
                SCREEN_PREFIX,
                "Capture a screen",
                &monitors,
                &here,
                cancel,
            )
            .await?
            .and_then(|i| Some(Picked::Screen(screens.get(i)?.units())))
        } else {
            pick(
                app,
                &state.picked,
                REGION_PREFIX,
                if mode == CaptureMode::Window {
                    "Capture a window"
                } else if scroll {
                    "Capture a scrolling area"
                } else {
                    "Capture a region"
                },
                &monitors,
                &here,
                cancel,
            )
            .await?
            .filter(OverlayPick::is_real)
            .and_then(|p| {
                Some(match p.window {
                    Some(id) => Picked::Window {
                        id,
                        rect: p.rect.units(),
                    },
                    None => Picked::Region(RegionPick {
                        screen: *screens.get(p.screen)?,
                        rect: p.rect,
                    }),
                })
            })
        };
        if picked.is_some() {
            pause(HIDE_DELAY).await;
        }
        Ok(picked)
    }

    /// Lets the user click the window that is then made `size` pixels (see [`pick_sized_window`]).
    pub async fn pick_sized(
        &self,
        window: &WebviewWindow,
        size: (u32, u32),
        cancel: &Arc<AtomicBool>,
    ) -> Result<Option<u64>, CmdError> {
        let here = monitor_here(&self.0, window)
            .ok_or_else(|| CmdError::new("unavailable", "no screen found"))?;
        // for a screenshot, without a last area
        if let Ok(mut r) = self.0.state::<RecordState>().region.lock() {
            *r = Some(RegionOffer {
                last: None,
                screen: None,
                scroll: false,
            });
        }
        pick_sized_window(&self.0, &here, "Capture a window", size, cancel).await
    }
}

impl Drop for Picking {
    fn drop(&mut self) {
        close_overlays(&self.0, REGION_PREFIX);
        close_overlays(&self.0, SCREEN_PREFIX);
        drop(Reset(&self.0.state::<RecordState>()));
        crate::tray::sync_dock(&self.0);
    }
}

/// Whether a screenshot's overlays go from a region to a window and back. Not a recording's, nor for a scrolling area or
/// a window made a size, nor where windows cannot be listed.
fn can_switch(offer: Option<RegionOffer>, sized: Option<(u32, u32)>) -> bool {
    offer.is_some_and(|o| !o.scroll) && sized.is_none() && sc_capture::window_list::available()
}

/// The size the clicked window is made, when it is.
fn asked_size(state: &RecordState) -> Option<(u32, u32)> {
    state.sized.lock().ok().and_then(|s| *s)
}

/// Goes from a region to a window and back, when [`can_switch`].
fn switch_pick(app: &AppHandle) {
    let state = app.state::<RecordState>();
    let offer = state.region.lock().ok().and_then(|r| *r);
    if can_switch(offer, asked_size(&state)) {
        state.window_pick.fetch_xor(true, Ordering::SeqCst);
        let _ = app.emit("region-offer", ());
    }
}

/// Space while the unfocused region overlays are open: moves the region while it is dragged (the overlay does it), else
/// switches between a region and a window.
fn space(app: &AppHandle, down: bool) {
    if app.state::<RecordState>().dragging.load(Ordering::SeqCst) {
        let _ = app.emit("region-space", down);
    } else if down {
        switch_pick(app);
    }
}

/// A focused region overlay's Space, when no region is being dragged.
#[tauri::command]
pub fn region_switch(app: AppHandle) {
    switch_pick(&app);
}

/// A region overlay says when a region is being dragged on it.
#[tauri::command]
pub fn region_dragging(state: tauri::State<'_, RecordState>, on: bool) {
    state.dragging.store(on, Ordering::SeqCst);
}

/// The last area and the index of its screen in `screens`; `None` when that screen is gone, moved or changed size.
fn still_on_screen(last: &RegionPick, screens: &[PhysRect]) -> Option<(usize, PhysRect)> {
    let i = screens.iter().position(|s| *s == last.screen)?;
    Some((i, last.rect))
}

/// The last area, while it is still there to be offered.
fn last_region(app: &AppHandle) -> Option<(usize, PhysRect)> {
    let state = app.try_state::<RecordState>()?;
    let offer = *state.region.lock().ok()?;
    offer?.last
}

/// The last area the open region overlays offer to capture again (not while they pick a window).
fn offered_region(app: &AppHandle) -> Option<(usize, PhysRect)> {
    let state = app.try_state::<RecordState>()?;
    if state.window_pick.load(Ordering::SeqCst) {
        return None;
    }
    last_region(app)
}

/// Esc while the last area is offered: takes it away and tells the overlays. False when none was offered (Esc then
/// cancels). Only this picker forgets it: the next one offers it again, unless another area is captured.
fn clear_offered_region(app: &AppHandle) -> bool {
    let Some(state) = app.try_state::<RecordState>() else {
        return false;
    };
    if state.window_pick.load(Ordering::SeqCst) {
        return false;
    }
    let cleared = state
        .region
        .lock()
        .ok()
        .and_then(|mut r| r.as_mut()?.last.take())
        .is_some();
    if cleared {
        let _ = app.emit("region-offer", ());
    }
    cleared
}

/// `rect` moved by about (`dx`, `dy`) desktop units, inside `screen` (desktop units too): by whole units, so the
/// capture keeps exactly its size.
fn moved_inside(rect: Rect, screen: Rect, dx: f64, dy: f64) -> Rect {
    let along = |at: f64, len: f64, from: f64, size: f64, d: f64| {
        let (min, max) = ((from - at).ceil(), (from + size - at - len).floor());
        at + d.round().min(max).max(min.min(0.0))
    };
    Rect {
        x: along(rect.x, rect.w, screen.x, screen.w, dx),
        y: along(rect.y, rect.h, screen.y, screen.h, dy),
        ..rect
    }
}

/// The offered area was dragged by (`dx`, `dy`) CSS pixels of its overlay: Enter or a click then captures it there.
#[tauri::command]
pub fn region_moved(
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
    dx: f64,
    dy: f64,
) -> RegionOfferView {
    let scale = window.scale_factor().unwrap_or(1.0);
    if let Ok(mut r) = state.region.lock()
        && let Some(offer) = r.as_mut()
        && let Some((_, rect)) = offer.last.as_mut()
        && let Some(screen) = offer.screen
    {
        // CSS pixels are points, the units of macOS
        let s = if cfg!(target_os = "macos") {
            1.0
        } else {
            scale
        };
        let to = moved_inside(rect.units(), screen.units(), dx * s, dy * s);
        *rect = from_units(to, rect.scale);
    }
    region_offer(window, state)
}

/// A region overlay's answer: Esc. The offered area goes first, then the picker.
#[tauri::command]
pub fn region_escape(app: AppHandle, state: tauri::State<'_, RecordState>) {
    if clear_offered_region(&app) {
        return;
    }
    if let Some(tx) = state.picked.lock().ok().and_then(|mut p| p.take()) {
        let _ = tx.send(None);
    }
    hide_overlays(&app, REGION_PREFIX);
}

/// Answers the region overlays with the offered area, where it is now.
fn pick_last_region(app: &AppHandle) {
    let Some((screen, rect)) = offered_region(app) else {
        return;
    };
    let state = app.state::<RecordState>();
    if let Some(tx) = state.picked.lock().ok().and_then(|mut p| p.take()) {
        let _ = tx.send(Some(OverlayPick {
            screen,
            rect,
            window: None,
        }));
    }
    hide_overlays(app, REGION_PREFIX);
}

/// A region overlay's answer: capture the last area again.
#[tauri::command]
pub fn capture_region_again(app: AppHandle) {
    pick_last_region(&app);
}

/// What a region overlay picks an area for (`region_offer`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct RegionOfferView {
    /// For a screenshot (false: a recording).
    capture: bool,
    /// A window is clicked (`record_windows`), not a region dragged.
    window: bool,
    /// Space goes from a region to a window and back.
    switch: bool,
    /// For a scrolling capture.
    scroll: bool,
    /// The clicked window is made this size first (pixels).
    sized: Option<(u32, u32)>,
    /// The last area can be captured again (Enter does it, on every overlay).
    again: bool,
    /// Where the last area is on this overlay (`None`: on another screen), in its CSS pixels.
    last: Option<CssOut>,
}

#[tauri::command]
pub fn region_offer(
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
) -> RegionOfferView {
    let offer = state.region.lock().ok().and_then(|r| *r);
    let window_pick = state.window_pick.load(Ordering::SeqCst);
    let last = offer.and_then(|o| o.last).filter(|_| !window_pick);
    let scale = window.scale_factor().unwrap_or(1.0);
    let origin = window
        .inner_position()
        .map(|p| (p.x as f64, p.y as f64))
        .unwrap_or((0.0, 0.0));
    RegionOfferView {
        capture: offer.is_some(),
        window: window_pick,
        scroll: offer.is_some_and(|o| o.scroll),
        switch: can_switch(offer, asked_size(&state)),
        sized: asked_size(&state),
        again: last.is_some(),
        last: last
            .filter(|(i, _)| overlay_index(window.label(), REGION_PREFIX) == Some(*i))
            .map(|(_, r)| units_to_css(r.units(), origin, scale)),
    }
}

/// A region overlay's answer: the dragged rectangle (CSS pixels of that overlay), or that of the clicked window
/// `window_id`; `None` when dismissed.
#[tauri::command]
pub fn record_region_picked(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
    rect: Option<CssRect>,
    window_id: Option<u64>,
) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let origin = window
        .inner_position()
        .map(|p| (p.x as f64, p.y as f64))
        .unwrap_or((0.0, 0.0));
    let picked = rect.and_then(|r| {
        let i = overlay_index(window.label(), REGION_PREFIX)?;
        Some(OverlayPick {
            screen: i,
            rect: css_to_phys(r, origin, scale),
            window: window_id,
        })
    });
    if let Some(tx) = state.picked.lock().ok().and_then(|mut p| p.take()) {
        let _ = tx.send(picked);
    }
    hide_overlays(&app, REGION_PREFIX);
}

/// A screen overlay's answer: `chosen` picks the overlay's monitor, false dismisses the picker.
#[tauri::command]
pub fn record_screen_picked(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
    chosen: bool,
) {
    let picked = if chosen {
        overlay_index(window.label(), SCREEN_PREFIX)
    } else {
        None
    };
    if let Some(tx) = state.screen_picked.lock().ok().and_then(|mut p| p.take()) {
        let _ = tx.send(picked);
    }
    hide_overlays(&app, SCREEN_PREFIX);
}

/// The windows a region overlay offers when a window is picked (`None`: a region is dragged), in the overlay's CSS
/// pixels, front to back: the other apps' windows and this app's workspace windows (the one that started the
/// recording too, unless it is hidden for it), not the overlays and bars. For a window made a size, only the ones that
/// can be resized (macOS: not the title bar of an app in full screen).
#[tauri::command]
pub async fn record_windows(
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
) -> Result<Option<Vec<CssWindow>>, CmdError> {
    if !state.window_pick.load(Ordering::SeqCst) {
        return Ok(None);
    }
    let scale = window.scale_factor().unwrap_or(1.0);
    let origin = window
        .inner_position()
        .map(|p| (p.x as f64, p.y as f64))
        .unwrap_or((0.0, 0.0));
    let hidden = state.hidden.lock().ok().and_then(|h| h.clone());
    let app = window.app_handle().clone();
    let sized = asked_size(&state).is_some();
    let list = blocking(move || {
        let mut list = crate::capture::recordable_windows(&app, hidden.as_deref());
        if sized {
            sc_capture::sized::retain_resizable(&mut list);
        }
        Ok(list)
    })
    .await?;
    Ok(Some(
        list.into_iter()
            .map(|w| CssWindow {
                id: w.id,
                rect: units_to_css(w.rect, origin, scale),
                title: crate::capture::window_title(&w.app, &w.title),
            })
            .collect(),
    ))
}

/// A window as a region overlay draws it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CssWindow {
    id: u64,
    rect: CssOut,
    title: String,
}

/// A rectangle in CSS pixels of an overlay (sent to it).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CssOut {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// A rectangle in desktop units ([`PhysRect::units`]) in the CSS pixels of an overlay whose inner position is
/// `origin` (physical pixels) and scale `scale`: the inverse of [`css_to_phys`] followed by `units`.
fn units_to_css(r: Rect, origin: (f64, f64), scale: f64) -> CssOut {
    let s = scale.max(0.1);
    if cfg!(target_os = "macos") {
        // points: one space for all screens; the overlay's origin in points is its physical origin / its scale
        CssOut {
            x: r.x - origin.0 / s,
            y: r.y - origin.1 / s,
            w: r.w,
            h: r.h,
        }
    } else {
        CssOut {
            x: (r.x - origin.0) / s,
            y: (r.y - origin.1) / s,
            w: r.w / s,
            h: r.h / s,
        }
    }
}

/// Records the microphone or not (the bar's switch): from now on, the recording restarting its segment if needed.
#[tauri::command]
pub fn studio_audio(state: tauri::State<'_, RecordState>, on: bool) {
    state.audio.store(on, Ordering::SeqCst);
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.info.audio = on;
    }
}

/// The microphones a recording can take (the bar's menu; the default input is not in it). Async: slow on Windows.
#[tauri::command]
pub async fn studio_audio_inputs() -> Result<Vec<sc_capture::record::AudioInput>, CmdError> {
    blocking(|| Ok(sc_capture::record::audio_inputs())).await
}

/// Records this microphone (`None`: the default input) from now on (the bar's menu), like [`studio_audio`].
#[tauri::command]
pub fn studio_audio_input(state: tauri::State<'_, RecordState>, id: Option<String>) {
    if let Ok(mut d) = state.mic_device.lock() {
        d.clone_from(&id);
    }
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.info.mic_device = id;
    }
}

/// Records the computer's own sound or not (the bar's switch), like [`studio_audio`].
#[tauri::command]
pub fn studio_system_audio(state: tauri::State<'_, RecordState>, on: bool) {
    state.system_audio.store(on, Ordering::SeqCst);
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.info.system_audio = on;
    }
}

/// How the video shows the pointer, from now on (the bar's button): a running segment restarts when the recorder
/// must show or leave out the pointer.
#[tauri::command]
pub fn studio_pointer(state: tauri::State<'_, RecordState>, pointer: Pointer) {
    if let Ok(mut p) = state.pointer.lock() {
        *p = pointer;
    }
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.info.pointer = pointer;
    }
}

/// The studio of the running recording, `None` when none runs. Every studio window reads it when it starts.
#[tauri::command]
pub fn studio_info(state: tauri::State<'_, RecordState>) -> Option<StudioInfo> {
    state.studio.lock().ok()?.as_ref().map(|s| s.info.clone())
}

/// Opens (`show`, at its first place) or closes the camera bubble. Async: a window built in a sync command
/// deadlocks on Windows.
#[tauri::command]
pub async fn studio_camera(
    app: AppHandle,
    state: tauri::State<'_, RecordState>,
    show: bool,
) -> Result<(), CmdError> {
    let area = state
        .studio
        .lock()
        .ok()
        .and_then(|s| s.as_ref().map(|s| s.area));
    let Some(area) = area else {
        return Ok(());
    };
    if show {
        if app.get_webview_window(CAMERA_LABEL).is_none() {
            open_camera(&app, area)?;
        }
    } else {
        close(&app, CAMERA_LABEL);
    }
    if let Ok(mut s) = state.studio.lock()
        && let Some(st) = s.as_mut()
    {
        st.info.camera = show;
        if !show {
            st.camera_full = false;
            st.bubble = None;
            if let Some(e) = &st.extras {
                e.no_camera();
            }
        }
    }
    order_studio(&app, show && camera_full(&state));
    Ok(())
}

/// Turns live drawing on (the overlay takes the pointer and the keyboard) or off (clicks go to the apps below
/// again, the overlay stops taking the keyboard).
#[tauri::command]
pub fn studio_draw(app: AppHandle, state: tauri::State<'_, RecordState>, on: bool) {
    let Some(w) = app.get_webview_window(DRAW_LABEL) else {
        return;
    };
    if on {
        let _ = w.set_focusable(true);
        let _ = w.set_ignore_cursor_events(false);
        let _ = w.set_focus();
        // focusing brought the overlay above the camera and the bar
        order_studio(&app, camera_full(&state));
    } else {
        let _ = w.set_ignore_cursor_events(true);
        let _ = w.set_focusable(false);
        give_keyboard_back(&app, &w);
    }
}

/// What a studio window shows is drawn on the video at the end: the log it goes to.
fn extras_of(state: &RecordState) -> Option<Arc<Extras>> {
    state.studio.lock().ok()?.as_ref()?.extras.clone()
}

/// The drawings on the overlay now (CSS pixels), or (`fading`) that begin to fade out (`going`: the ids of those that do
/// so by themselves), for a video they are drawn on at
/// the end ([`StudioInfo::composited`]).
#[tauri::command]
pub fn studio_drawings(
    state: tauri::State<'_, RecordState>,
    annotations: Vec<sc_annotate::Annotation>,
    fading: bool,
    going: Vec<String>,
) {
    if let Some(e) = extras_of(&state) {
        e.drawings(annotations, fading, going);
    }
}

/// The camera bubble's place in the window at `area`, both in physical pixels, without the room around the disc.
fn disc_in(area: PhysRect, bubble: PhysRect) -> Rect {
    let slack = BUBBLE_SLACK * bubble.scale;
    Rect {
        x: bubble.x + slack - area.x,
        y: bubble.y + slack - area.y,
        w: bubble.w - 2.0 * slack,
        h: bubble.h - 2.0 * slack,
    }
}

/// A picture of the camera as the bubble shows it (a JPEG as the request body), for a video it is drawn on at the end
/// ([`StudioInfo::composited`]). Headers: `x-age` = milliseconds since it was taken, `x-full` = 1 when it fills the
/// window, `x-ring` = the border's width (CSS pixels), `x-color` = its color (`r,g,b`).
#[tauri::command]
pub async fn studio_camera_picture(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), CmdError> {
    let number = |k: &str| {
        let v = request.headers().get(k)?.to_str().ok()?;
        v.parse::<f64>().ok().filter(|v| v.is_finite())
    };
    let tauri::ipc::InvokeBody::Raw(jpeg) = request.body() else {
        return Err(CmdError::invalid("the picture must be sent as raw bytes"));
    };
    let age = Duration::from_secs_f64(number("x-age").unwrap_or(0.0).clamp(0.0, 5000.0) / 1000.0);
    let at = SystemTime::now() - age;
    let full = number("x-full") == Some(1.0);
    let mut color = [255u8; 3];
    let text = request
        .headers()
        .get("x-color")
        .and_then(|v| v.to_str().ok());
    for (c, v) in color.iter_mut().zip(text.unwrap_or_default().split(',')) {
        *c = v.parse().unwrap_or(255);
    }
    let Some(w) = app.get_webview_window(CAMERA_LABEL) else {
        return Ok(());
    };
    let (Ok(p), Ok(s), Ok(scale)) = (w.outer_position(), w.inner_size(), w.scale_factor()) else {
        return Ok(());
    };
    let window = PhysRect {
        x: f64::from(p.x),
        y: f64::from(p.y),
        w: f64::from(s.width),
        h: f64::from(s.height),
        scale,
    };
    let state = app.state::<RecordState>();
    let found = state.studio.lock().ok().and_then(|mut s| {
        let st = s.as_mut()?;
        // a picture that was on its way when the camera was turned off
        if !st.info.camera {
            return None;
        }
        let extras = st.extras.clone()?;
        // the followed window is moving: the bubble keeps its place in it, its own window is just late
        let moving = st.moved.is_some_and(|t| t.elapsed() < STEADY);
        let disc = match st.bubble {
            Some(known) if moving => known,
            _ => disc_in(st.area, window),
        };
        if !full {
            st.bubble = Some(disc);
        }
        Some((extras, disc))
    });
    if let Some((extras, disc)) = found {
        let look = CameraLook {
            disc,
            full,
            ring: number("x-ring").unwrap_or(0.0).clamp(0.0, 100.0) * scale,
            color,
        };
        extras.camera(at, look, jpeg)?;
    }
    Ok(())
}

/// A box of the live drawing to blur: logical points of the overlay window (= its page's CSS pixels).
#[derive(Debug, Clone, Copy, Deserialize)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub struct BlurBox {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Blurs what is under the drawing overlay in `boxes` (the live redactions), replacing the boxes shown before. The page
/// cannot do it (it does not see the other apps' pixels): macOS puts system blur views (`NSVisualEffectView`, blending
/// behind the window) under the page, so the blur is live and the recorder captures it. False where the platform does
/// not blur: the page then draws solid boxes.
#[tauri::command]
pub fn studio_blur(app: AppHandle, boxes: Vec<BlurBox>) -> bool {
    #[cfg(target_os = "macos")]
    {
        let Some(w) = app.get_webview_window(DRAW_LABEL) else {
            return false;
        };
        let _ = app.run_on_main_thread(move || {
            let Ok(ptr) = w.ns_window() else { return };
            if ptr.is_null() {
                return;
            }
            // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
            let ns: &objc2_app_kit::NSWindow = unsafe { &*(ptr as *const objc2_app_kit::NSWindow) };
            set_blur_views(ns, &boxes);
        });
        true
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, boxes);
        false
    }
}

/// The blur views of the drawing overlay: under the page (the first subviews of the window's content view), one per box.
#[cfg(target_os = "macos")]
fn set_blur_views(ns: &objc2_app_kit::NSWindow, boxes: &[BlurBox]) {
    use objc2::MainThreadOnly;
    use objc2_app_kit::{
        NSUserInterfaceItemIdentification, NSVisualEffectBlendingMode, NSVisualEffectMaterial,
        NSVisualEffectState, NSVisualEffectView, NSWindowOrderingMode,
    };
    use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
    const ID: &str = "sc-live-blur";
    let (Some(mtm), Some(content)) = (MainThreadMarker::new(), ns.contentView()) else {
        return;
    };
    let id = NSString::from_str(ID);
    for v in content.subviews().iter() {
        if v.identifier().is_some_and(|i| i.isEqualToString(&id)) {
            v.removeFromSuperview();
        }
    }
    let bounds = content.bounds();
    let flipped = content.isFlipped();
    for b in boxes.iter().filter(|b| b.w > 0.0 && b.h > 0.0) {
        let y = if flipped {
            b.y
        } else {
            bounds.size.height - b.y - b.h
        };
        let frame = NSRect::new(NSPoint::new(b.x, y), NSSize::new(b.w, b.h));
        let v = NSVisualEffectView::initWithFrame(NSVisualEffectView::alloc(mtm), frame);
        v.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
        v.setMaterial(NSVisualEffectMaterial::FullScreenUI);
        v.setState(NSVisualEffectState::Active);
        v.setIdentifier(Some(&id));
        // below the page: its drawings stay on top and it keeps the clicks
        content.addSubview_positioned_relativeTo(&v, NSWindowOrderingMode::Below, None);
    }
}

/// Not focusable does not stop a window that is already key from being it: on macOS, when the overlay is the key
/// window, the app deactivates so that the previously active app gets the keyboard back.
fn give_keyboard_back(app: &AppHandle, overlay: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let overlay = overlay.clone();
        let _ = app.run_on_main_thread(move || {
            use objc2_app_kit::{NSApplication, NSWindow};
            use objc2_foundation::MainThreadMarker;
            let Ok(ptr) = overlay.ns_window() else { return };
            let Some(mtm) = MainThreadMarker::new() else {
                return;
            };
            if ptr.is_null() {
                return;
            }
            // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
            let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
            if ns.isKeyWindow() {
                NSApplication::sharedApplication(mtm).deactivate();
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, overlay);
}

/// ⌘Z / ⇧⌘Z from the native menu while the drawing overlay has the keyboard: undoes the drawing (`studio-cmd`
/// sent to the overlay only) instead of reaching a workspace window. True when it was taken.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn studio_menu_command(app: &AppHandle, id: &str) -> bool {
    let cmd = match id {
        "edit.undo" => "undo",
        "edit.redo" => "redo",
        _ => return false,
    };
    let recording = app
        .try_state::<RecordState>()
        .is_some_and(|s| s.active.load(Ordering::SeqCst));
    let draw_focused = app
        .get_webview_window(DRAW_LABEL)
        .is_some_and(|w| w.is_focused().unwrap_or(false));
    if !(recording && draw_focused) {
        return false;
    }
    let _ = app.emit_to(DRAW_LABEL, "studio-cmd", serde_json::json!({ "cmd": cmd }));
    true
}

/// What is missing for screen recording on this machine, and how to install it.
#[tauri::command]
pub fn record_setup() -> sc_capture::record::Setup {
    sc_capture::record::setup()
}

/// Ends the recording and saves it.
#[tauri::command]
pub fn stop_recording(app: AppHandle, state: tauri::State<'_, RecordState>) {
    state.stop.store(true, Ordering::SeqCst);
    // tell the windows at once; the recorder takes a moment to finish its file
    if state.active.load(Ordering::SeqCst) {
        let status = state.clock.lock().ok().and_then(|c| {
            let mut s = c.as_ref()?.status();
            s.phase = Phase::Stopping;
            Some(s)
        });
        if let Some(s) = status {
            let _ = app.emit("record-state", s);
        }
    }
}

/// Pauses (`paused`) or resumes the recording; the windows follow through `record-state`.
#[tauri::command]
pub fn pause_recording(state: tauri::State<'_, RecordState>, paused: bool) {
    state.pause.store(paused, Ordering::SeqCst);
}

/// The running recording's state, `None` when none runs.
#[tauri::command]
pub fn record_status(state: tauri::State<'_, RecordState>) -> Option<RecordStatus> {
    state.clock.lock().ok()?.as_ref().map(Clock::status)
}

/// Ends the recording (or the area picker) without saving.
#[tauri::command]
pub fn cancel_recording(state: tauri::State<'_, RecordState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_the_camera_bubble_gets_the_camera() {
        use super::{PermissionKind as K, PermissionResponse as R, page_permission};
        assert_eq!(page_permission(super::CAMERA_LABEL, K::Camera), R::Allow);
        assert_eq!(
            page_permission(super::CAMERA_LABEL, K::Microphone),
            R::Default
        );
        assert_eq!(page_permission(super::DRAW_LABEL, K::Camera), R::Default);
    }

    #[test]
    fn countdown_is_centered_on_the_area_and_stays_on_screen() {
        let r = |x, y, w, h| super::Rect { x, y, w, h };
        let screen = r(1000.0, 0.0, 800.0, 600.0);
        let at = |a| super::countdown_square(a, screen);
        assert_eq!(
            at(Some(r(1100.0, 100.0, 400.0, 200.0))),
            r(1236.0, 136.0, 128.0, 128.0)
        );
        assert_eq!(
            at(Some(r(1000.0, 580.0, 20.0, 20.0))),
            r(1000.0, 472.0, 128.0, 128.0)
        );
        assert_eq!(at(None), r(1336.0, 128.0, 128.0, 128.0));
    }

    #[test]
    fn an_outline_is_around_the_area_and_on_its_screen() {
        let r = |x: f64, y: f64, w: f64, h: f64| Rect { x, y, w, h };
        let screen = r(1000.0, 0.0, 800.0, 600.0);
        assert_eq!(
            cut_to(framed(r(1100.0, 100.0, 200.0, 50.0)), screen),
            r(1096.0, 96.0, 208.0, 58.0)
        );
        // not on the screen next to it
        assert_eq!(
            cut_to(framed(r(1000.0, 100.0, 200.0, 50.0)), screen),
            r(1000.0, 96.0, 204.0, 58.0)
        );
        assert_eq!(cut_to(framed(screen), screen), screen);
    }

    #[test]
    fn a_window_is_cut_to_its_screen() {
        let r = |x, y, w, h| Rect { x, y, w, h };
        let screen = r(100.0, 0.0, 800.0, 600.0);
        let inside = r(200.0, 50.0, 300.0, 200.0);
        assert_eq!(cut_to(inside, screen), inside);
        assert_eq!(
            cut_to(r(50.0, 500.0, 100.0, 200.0), screen),
            r(100.0, 500.0, 50.0, 100.0)
        );
    }

    #[test]
    fn a_moved_region_keeps_its_size_and_its_screen() {
        let r = |x, y, w, h| Rect { x, y, w, h };
        let screen = r(-1000.0, 0.0, 1000.0, 800.0);
        let area = r(-900.5, 100.0, 300.0, 200.0);
        assert_eq!(
            moved_inside(area, screen, 20.4, -10.6),
            r(-880.5, 89.0, 300.0, 200.0)
        );
        assert_eq!(
            moved_inside(area, screen, -500.0, -500.0),
            r(-999.5, 0.0, 300.0, 200.0)
        );
        assert_eq!(
            moved_inside(area, screen, 5000.0, 5000.0),
            r(-300.5, 600.0, 300.0, 200.0)
        );
        // the whole screen has nowhere to go
        assert_eq!(moved_inside(screen, screen, 50.0, 50.0), screen);
    }

    #[test]
    fn only_a_plain_screenshot_switches_to_a_window() {
        let offer = |scroll| {
            Some(RegionOffer {
                last: None,
                screen: None,
                scroll,
            })
        };
        assert_eq!(
            can_switch(offer(false), None),
            sc_capture::window_list::available()
        );
        assert!(!can_switch(offer(false), Some((1280, 800))));
        assert!(!can_switch(offer(true), None));
        assert!(!can_switch(None, None));
    }

    #[test]
    fn the_last_region_is_offered_on_its_own_screen_only() {
        let screen = |x, w, scale| PhysRect {
            x,
            y: 0.0,
            w,
            h: 900.0,
            scale,
        };
        let rect = PhysRect {
            x: 1500.0,
            y: 20.0,
            w: 300.0,
            h: 200.0,
            scale: 1.0,
        };
        let last = RegionPick {
            screen: screen(1440.0, 1920.0, 1.0),
            rect,
        };
        let main = screen(0.0, 1440.0, 1.0);
        assert_eq!(
            still_on_screen(&last, &[main, last.screen]),
            Some((1, rect))
        );
        // unplugged, moved, or at another scale
        assert_eq!(still_on_screen(&last, &[main]), None);
        assert_eq!(
            still_on_screen(&last, &[main, screen(-1920.0, 1920.0, 1.0)]),
            None
        );
        assert_eq!(
            still_on_screen(&last, &[main, screen(1440.0, 1920.0, 1.25)]),
            None
        );
    }

    #[test]
    fn real_home_of_a_sandbox_container() {
        use std::path::Path;
        assert_eq!(
            super::real_home(Path::new(
                "/Users/ann/Library/Containers/com.skitchcraft.app/Data"
            )),
            Some(Path::new("/Users/ann").to_path_buf())
        );
        assert_eq!(super::real_home(Path::new("/Users/ann")), None);
    }

    use super::*;

    #[test]
    fn css_rect_maps_to_the_desktop() {
        let r = css_to_phys(
            CssRect {
                x: 10.0,
                y: 20.0,
                w: 100.0,
                h: 50.0,
            },
            (1920.0, 0.0),
            2.0,
        );
        assert_eq!(
            r,
            PhysRect {
                x: 1940.0,
                y: 40.0,
                w: 200.0,
                h: 100.0,
                scale: 2.0
            }
        );
        let Area::Rect(a) = r.to_area() else { panic!() };
        if cfg!(target_os = "macos") {
            assert_eq!((a.x, a.y, a.w, a.h), (970.0, 20.0, 100.0, 50.0));
        } else {
            assert_eq!((a.x, a.y, a.w, a.h), (1940.0, 40.0, 200.0, 100.0));
        }
    }

    #[test]
    fn helper_windows() {
        assert!(is_helper(BAR_LABEL) && is_helper("rec-region-0") && is_helper("rec-screen-1"));
        assert!(!is_helper("main") && !is_helper("w2"));
    }

    #[test]
    fn studio_windows_are_helpers() {
        assert!(is_helper(DRAW_LABEL) && is_helper(CAMERA_LABEL));
    }

    #[test]
    fn options_default_to_off() {
        let o: RecordOptions = serde_json::from_str("{}").unwrap();
        assert_eq!(o, RecordOptions::default());
        let o: RecordOptions = serde_json::from_str(r#"{"audio":true,"camera":false}"#).unwrap();
        assert!(o.audio && !o.camera && !o.system_audio);
        let o: RecordOptions = serde_json::from_str(r#"{"systemAudio":true}"#).unwrap();
        assert!(o.system_audio && !o.audio && o.mic_device.is_none());
        let o: RecordOptions = serde_json::from_str(r#"{"micDevice":"usb"}"#).unwrap();
        assert_eq!(o.mic_device.as_deref(), Some("usb"));
        assert_eq!(o.pointer, Pointer::Normal);
        for (json, p) in [
            ("hidden", Pointer::Hidden),
            ("normal", Pointer::Normal),
            ("big", Pointer::Big),
        ] {
            let o: RecordOptions =
                serde_json::from_str(&format!(r#"{{"pointer":"{json}"}}"#)).unwrap();
            assert_eq!(o.pointer, p);
        }
    }

    #[test]
    fn bar_goes_above_the_area_else_below_else_inside() {
        let screen = PhysRect {
            x: 0.0,
            y: 0.0,
            w: 1440.0,
            h: 900.0,
            scale: 1.0,
        };
        let area = |x, y, w, h| PhysRect {
            x,
            y,
            w,
            h,
            scale: 1.0,
        };
        let inset = if cfg!(target_os = "macos") {
            40.0
        } else {
            12.0
        };
        let b = bar_rect(&screen, area(400.0, 300.0, 400.0, 300.0), (600.0, 88.0));
        assert_eq!((b.x, b.y), (300.0, 200.0));
        let b = bar_rect(&screen, area(400.0, 60.0, 400.0, 300.0), (600.0, 88.0));
        assert_eq!((b.x, b.y), (300.0, 372.0));
        let b = bar_rect(&screen, screen, (600.0, 88.0));
        assert_eq!((b.x, b.y), (420.0, inset));
    }

    #[test]
    fn pointer_maps_into_the_overlay() {
        // a window at (100, 50), 400 x 300
        let at = |x, y| pointer_in(x, y, (100.0, 50.0), (400.0, 300.0));
        assert_eq!(at(100.0, 50.0), Some(PointerAt { x: 0.0, y: 0.0 }));
        assert_eq!(at(300.0, 200.0), Some(PointerAt { x: 200.0, y: 150.0 }));
        assert_eq!(at(99.0, 100.0), None);
        assert_eq!(at(500.0, 100.0), None);
        assert_eq!(at(200.0, 350.0), None);
    }

    #[test]
    fn the_bar_reads_the_camera_as_on_before_its_window_opens() {
        let area = PhysRect {
            x: 0.0,
            y: 0.0,
            w: 800.0,
            h: 600.0,
            scale: 1.0,
        };
        for camera in [true, false] {
            let state = RecordState::default();
            let options = RecordOptions {
                camera,
                ..Default::default()
            };
            super::set_studio(&state, area, &options, None);
            let studio = state.studio.lock().unwrap();
            assert_eq!(studio.as_ref().unwrap().info.camera, camera);
        }
    }

    #[test]
    fn studio_info_json() {
        let area = PhysRect {
            x: 200.0,
            y: 100.0,
            w: 800.0,
            h: 600.0,
            scale: 2.0,
        };
        let info = StudioInfo {
            area: area.logical(),
            scale: 2.0,
            audio: true,
            can_audio: true,
            mic_device: Some("BuiltInMicrophoneDevice".into()),
            system_audio: false,
            can_system_audio: true,
            camera: false,
            pointer: Pointer::Big,
            can_hide_pointer: true,
            composited: false,
        };
        assert_eq!(
            serde_json::to_value(&info).unwrap(),
            serde_json::json!({
                "area": {"x": 100.0, "y": 50.0, "w": 400.0, "h": 300.0},
                "scale": 2.0, "audio": true, "canAudio": true, "micDevice": "BuiltInMicrophoneDevice",
                "systemAudio": false,
                "canSystemAudio": true, "camera": false, "pointer": "big", "canHidePointer": true,
                "composited": false
            })
        );
    }

    #[test]
    fn window_rect_maps_into_the_overlay() {
        let r = Rect {
            x: 300.0,
            y: 200.0,
            w: 400.0,
            h: 100.0,
        };
        let css = units_to_css(r, (100.0, 0.0), 2.0);
        if cfg!(target_os = "macos") {
            assert_eq!(
                css,
                CssOut {
                    x: 250.0,
                    y: 200.0,
                    w: 400.0,
                    h: 100.0
                }
            );
        } else {
            assert_eq!(
                css,
                CssOut {
                    x: 100.0,
                    y: 100.0,
                    w: 200.0,
                    h: 50.0
                }
            );
            // and back: the overlay's CSS rectangle is the window on the desktop
            let back = css_to_phys(
                CssRect {
                    x: css.x,
                    y: css.y,
                    w: css.w,
                    h: css.h,
                },
                (100.0, 0.0),
                2.0,
            )
            .units();
            assert_eq!(back, r);
        }
    }

    #[test]
    fn bubble_sits_bottom_left_inside_the_area() {
        let area = PhysRect {
            x: 100.0,
            y: 50.0,
            w: 1000.0,
            h: 600.0,
            scale: 2.0,
        };
        let b = bubble_rect(area);
        // 212 pt window, circle 24 pt from the corner: the window is 8 pt from the corner
        assert_eq!((b.w, b.h), (424.0, 424.0));
        assert_eq!((b.x, b.y), (100.0 + 16.0, 50.0 + 600.0 - 16.0 - 424.0));
        // an area smaller than the bubble: the window starts at the area's corner
        let tiny = PhysRect {
            x: 10.0,
            y: 10.0,
            w: 200.0,
            h: 150.0,
            scale: 1.0,
        };
        let b = bubble_rect(tiny);
        assert_eq!((b.x, b.y), (10.0, 10.0));
    }

    #[test]
    fn a_frame_knows_where_the_window_is_in_it() {
        let r = |w| Rect {
            x: 0.0,
            y: 0.0,
            w,
            h: 9.0,
        };
        let at = |ms| Duration::from_secs_f64(ms / 1000.0);
        assert_eq!(shown_at(&[], at(5.0)), None);
        let shown = [
            (at(0.0), r(1.0)),
            (at(1000.0), r(2.0)),
            (at(1050.0), r(3.0)),
        ];
        assert_eq!(shown_at(&shown, at(0.0)), Some(r(1.0)));
        assert_eq!(shown_at(&shown, at(900.0)), Some(r(1.0)));
        // the time of a frame is rounded to the steady rate
        assert_eq!(shown_at(&shown, at(995.0)), Some(r(2.0)));
        assert_eq!(shown_at(&shown, at(9000.0)), Some(r(3.0)));
    }

    #[test]
    fn a_recording_waits_for_its_window() {
        let shown = WindowNow::Shown(Rect {
            x: 0.0,
            y: 0.0,
            w: 9.0,
            h: 9.0,
        });
        // running: only when the recorder cannot go on
        assert!(!window_waits(false, &shown, false, false));
        assert!(!window_waits(false, &WindowNow::Hidden, false, true));
        assert!(window_waits(false, &WindowNow::Hidden, true, true));
        assert!(window_waits(false, &shown, true, true));
        // paused: until it shows and keeps its size, whatever the last segment's size
        assert!(!window_waits(true, &shown, true, true));
        assert!(window_waits(true, &shown, false, false));
        assert!(window_waits(true, &WindowNow::Hidden, false, true));
    }

    #[test]
    fn the_bubble_goes_along_with_the_window_and_stays_inside() {
        let r = |x, y, w, h| Rect { x, y, w, h };
        let old = r(100.0, 100.0, 800.0, 600.0);
        let bubble = r(108.0, 480.0, 212.0, 212.0);
        // moved
        assert_eq!(
            bubble_along(bubble, old, r(-300.0, 150.0, 800.0, 600.0)),
            r(-292.0, 530.0, 212.0, 212.0)
        );
        // made lower: the bubble moves up
        assert_eq!(
            bubble_along(bubble, old, r(100.0, 100.0, 800.0, 400.0)),
            r(108.0, 288.0, 212.0, 212.0)
        );
        // smaller than the bubble: at its corner
        assert_eq!(
            bubble_along(bubble, old, r(50.0, 60.0, 100.0, 100.0)),
            r(50.0, 60.0, 212.0, 212.0)
        );
    }

    #[test]
    fn the_disc_is_the_bubble_without_its_room() {
        let r = |x, y, w, h, scale| PhysRect { x, y, w, h, scale };
        let disc = disc_in(
            r(100.0, 50.0, 800.0, 600.0, 2.0),
            r(120.0, 60.0, 424.0, 424.0, 2.0),
        );
        assert_eq!((disc.x, disc.y, disc.w, disc.h), (52.0, 42.0, 360.0, 360.0));
    }

    #[test]
    fn picker_labels() {
        assert_eq!(overlay_index("rec-screen-0", SCREEN_PREFIX), Some(0));
        assert_eq!(overlay_index("rec-region-12", REGION_PREFIX), Some(12));
        assert_eq!(overlay_index("rec-region-1", SCREEN_PREFIX), None);
        assert_eq!(overlay_index("rec-screen-x", SCREEN_PREFIX), None);
        assert_eq!(overlay_index(BAR_LABEL, REGION_PREFIX), None);
    }

    #[test]
    fn screens_of_different_scales_share_one_space_in_points() {
        // a 1x portrait screen left of a 2x main screen: macOS reports its physical origin as points × 1
        let portrait = PhysRect {
            x: -1440.0,
            y: -600.0,
            w: 1440.0,
            h: 2560.0,
            scale: 1.0,
        };
        let main = PhysRect {
            x: 0.0,
            y: 0.0,
            w: 3024.0,
            h: 1964.0,
            scale: 2.0,
        };
        let (p, m) = (portrait.units(), main.units());
        if cfg!(target_os = "macos") {
            assert_eq!((p.x, p.y, p.w, p.h), (-1440.0, -600.0, 1440.0, 2560.0));
            assert_eq!((m.x, m.y, m.w, m.h), (0.0, 0.0, 1512.0, 982.0));
        } else {
            assert_eq!((m.w, m.h), (3024.0, 1964.0));
        }
    }

    #[test]
    #[ignore]
    fn paused_recording_is_joined() {
        let never = AtomicBool::new(false);
        let area = Area::Rect(Rect {
            x: 0.0,
            y: 0.0,
            w: 320.0,
            h: 200.0,
        });
        let mut rec = sc_capture::record::start(area, Audio::default(), true, false, &never)
            .unwrap()
            .unwrap();
        std::thread::sleep(Duration::from_millis(1200));
        rec.pause().unwrap();
        std::thread::sleep(Duration::from_millis(1500));
        rec.resume().unwrap();
        std::thread::sleep(Duration::from_millis(1200));
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("joined.mov");
        rec.finish(
            &dest,
            |parts, d| sc_engine::concat_videos(parts, d).map_err(|e| e.to_string()),
            |v, d, c| sc_engine::crop_video(v, d, (c.x, c.y, c.w, c.h)).map_err(|e| e.to_string()),
        )
        .unwrap();
        assert!(std::fs::metadata(&dest).unwrap().len() > 0);
        if let Ok(keep) = std::env::var("SC_KEEP_RECORDING") {
            std::fs::copy(&dest, keep).unwrap();
        }
    }

    #[test]
    fn clock_skips_the_pauses() {
        let mut c = Clock {
            phase: Phase::Recording,
            recorded: Duration::from_secs(5),
            window_closed: false,
            drawn: None,
            extras_lost: false,
            since: None,
            can_pause: true,
        };
        c.set(Phase::Paused);
        assert_eq!(c.status().recorded_ms, 5000);
        assert_eq!(c.status().phase, Phase::Paused);
        c.set(Phase::Recording);
        assert!(c.since.is_some());
        c.set(Phase::Stopping);
        assert!(c.since.is_none() && c.recorded >= Duration::from_secs(5));
    }

    #[test]
    fn pick_waits_and_cancels() {
        let (tx, rx) = channel();
        tx.send(None).unwrap();
        assert_eq!(
            wait_pick::<PhysRect>(rx, &AtomicBool::new(false), || {}),
            None
        );
        let (_tx, rx) = channel::<Option<PhysRect>>();
        assert_eq!(wait_pick(rx, &AtomicBool::new(true), || {}), None);
    }
}
