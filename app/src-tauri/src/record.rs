//! Screen recording (video capture) commands.
//!
//! `record_screen` runs the whole recording and resolves with the saved video's path when it ends:
//! 1. the area: a whole screen (with several monitors, clicked on one `rec-screen-<n>` overlay per monitor,
//!    `record_screen_picked`), or a region dragged on any screen's `rec-region-<n>` overlay (`record_region_picked`); on
//!    Wayland the system picker (`slurp`) instead;
//! 2. the recorder process (`sc_capture::record`), with a small always-on-top `rec-bar` window (Stop, Discard) that
//!    is kept out of the recording where the OS allows it;
//! 3. `stop_recording` (the bar, the main window's status, or any global capture shortcut) saves the video into
//!    `<Videos>/SkitchCraft/`; `cancel_recording` discards it.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sc_capture::CaptureMode;
use sc_capture::record::{Area, Rect};
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::capture::capture_error;
use crate::commands::blocking;
use crate::error::CmdError;

/// Label prefix of the region picker overlays, one per monitor (`rec-region-0`, `rec-region-1`…).
pub const REGION_PREFIX: &str = "rec-region-";
/// Label prefix of the screen picker overlays, one per monitor (`rec-screen-0`, `rec-screen-1`…).
pub const SCREEN_PREFIX: &str = "rec-screen-";
/// Label of the recording control bar window.
pub const BAR_LABEL: &str = "rec-bar";
/// Time for the hidden window to leave the screen before recording.
const HIDE_DELAY: Duration = Duration::from_millis(250);
const POLL: Duration = Duration::from_millis(50);
/// How often a picker follows the pointer (about once a frame).
const PICK_POLL: Duration = Duration::from_millis(16);
/// The hovered screen is sent again this often (in `PICK_POLL` ticks), for an overlay that loaded late.
const HOVER_REPEAT: u32 = 15;
/// Size of the control bar (logical pixels).
const BAR_SIZE: (f64, f64) = (300.0, 44.0);

/// True for the helper windows of a recording (they never receive app-level events).
pub fn is_helper(label: &str) -> bool {
    label.starts_with("rec-")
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
    /// Where a region overlay sends its monitor index and the dragged region (physical pixels), `None` when
    /// dismissed.
    picked: Answer<(usize, PhysRect)>,
    /// Where a screen overlay sends the index of the clicked monitor, `None` when dismissed.
    screen_picked: Answer<usize>,
    /// Asked for by the bar or the main window: pause (true) or record (false).
    pause: Arc<AtomicBool>,
    /// Where the running recording is, `None` when none runs.
    clock: Arc<Mutex<Option<Clock>>>,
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
}

/// Sets the phase and tells every window (`record-state`).
fn set_phase(app: &AppHandle, clock: &Mutex<Option<Clock>>, phase: Phase) {
    let status = clock.lock().ok().and_then(|mut c| {
        let c = c.as_mut()?;
        c.set(phase);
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
        self.0.busy.store(false, Ordering::SeqCst);
    }
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(RecordState::default());
    Ok(())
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

    fn intersects(&self, o: &PhysRect) -> bool {
        self.x < o.x + o.w && o.x < self.x + self.w && self.y < o.y + o.h && o.y < self.y + self.h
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
            .focused(focus)
            // the first click on an overlay that is not focused (another monitor) already picks
            .accept_first_mouse(true)
            .visible(false)
            .build()
            .map_err(window_error)?;
        place(&w, monitor_rect(m), true);
        let _ = w.show();
        if focus {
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

/// Shows the overlays and waits for their answer (`None` when dismissed or cancelled).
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
            // The overlays are told which screen the pointer is on (`record-hover`): a webview only sees the
            // pointer while its window is focused, so CSS hover lags and can stay on a screen the pointer left.
            // That overlay is also focused, for Esc.
            let tick = move || {
                if !follow_pointer {
                    return;
                }
                let i = pointer_monitor(&app, &screens).or(last);
                ticks += 1;
                if i != last {
                    last = i;
                    ticks = 0;
                    if let Some(w) = i.and_then(|i| app.get_webview_window(&format!("{prefix}{i}")))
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
    picked
}

/// Opens the control bar at the top centre of the monitor, outside the recorded area when it fits.
fn open_bar(app: &AppHandle, monitor: &PhysRect, area: Option<PhysRect>) -> Result<(), CmdError> {
    if let Some(old) = app.get_webview_window(BAR_LABEL) {
        let _ = old.destroy();
    }
    let s = monitor.scale;
    let (bw, bh) = (BAR_SIZE.0 * s, BAR_SIZE.1 * s);
    let margin = 12.0 * s;
    // below the macOS menu bar / Windows top edge
    let top = monitor.y
        + if cfg!(target_os = "macos") {
            40.0 * s
        } else {
            margin
        };
    let mut bar = PhysRect {
        x: monitor.x + (monitor.w - bw) / 2.0,
        y: top,
        w: bw,
        h: bh,
        scale: s,
    };
    if let Some(a) = area.filter(|a| a.intersects(&bar)) {
        if a.y + a.h + margin + bh <= monitor.y + monitor.h {
            bar.y = a.y + a.h + margin;
        } else if a.y - margin - bh >= monitor.y {
            bar.y = a.y - margin - bh;
        }
    }
    let w = WebviewWindowBuilder::new(app, BAR_LABEL, WebviewUrl::default())
        .title("Recording")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        // macOS and Windows leave the bar out of screen recordings
        .content_protected(true)
        .inner_size(BAR_SIZE.0, BAR_SIZE.1)
        .visible(false)
        .build()
        .map_err(window_error)?;
    let _ = w.set_size(LogicalSize::new(BAR_SIZE.0, BAR_SIZE.1));
    place(&w, bar, false);
    let _ = w.show();
    Ok(())
}

fn close(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.destroy();
    }
}

/// Where a new recording is saved: `<Videos>/SkitchCraft/Screen Recording <time>.<ext>`, never over a file.
fn destination(app: &AppHandle) -> PathBuf {
    let base = app
        .path()
        .video_dir()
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
) -> Result<Option<String>, CmdError> {
    if mode == CaptureMode::Window {
        return Err(CmdError::new(
            "unavailable",
            "window recording is not available yet",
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
    if hide_window {
        let _ = window.hide();
        pause(HIDE_DELAY).await;
    }
    let result = run(&app, &state, mode, &monitor, screen, cancel, stop).await;
    close_overlays(&app, REGION_PREFIX);
    close_overlays(&app, SCREEN_PREFIX);
    close(&app, BAR_LABEL);
    restore(&window, hide_window);
    result
}

async fn run(
    app: &AppHandle,
    state: &RecordState,
    mode: CaptureMode,
    monitor: &tauri::Monitor,
    screen: PhysRect,
    cancel: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
) -> Result<Option<String>, CmdError> {
    // 1. the area, and the monitor that shows the control bar
    let mut screen = screen;
    let mut monitors = app.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        monitors.push(monitor.clone());
    }
    let (area, rect) = if !sc_capture::record::rect_from_app() {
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
        let picked = pick(
            app,
            &state.picked,
            REGION_PREFIX,
            "Record a region",
            &monitors,
            monitor,
            &cancel,
        )
        .await?;
        let Some((m, r)) = picked
            .filter(|(_, r)| r.w >= 2.0 && r.h >= 2.0)
            .and_then(|(i, r)| Some((monitors.get(i)?, r)))
        else {
            return Ok(None);
        };
        screen = monitor_rect(m);
        pause(HIDE_DELAY).await;
        (r.to_area(), Some(r))
    };
    // 2. the recorder
    let c = cancel.clone();
    let rec = blocking(move || sc_capture::record::start(area, &c).map_err(capture_error)).await;
    let Some(mut rec) = (match rec {
        Err(e) if e.code == "cancelled" => return Ok(None),
        r => r?,
    }) else {
        return Ok(None);
    };
    state.pause.store(false, Ordering::SeqCst);
    if let Ok(mut c) = state.clock.lock() {
        *c = Some(Clock {
            phase: Phase::Recording,
            recorded: Duration::ZERO,
            since: Some(Instant::now()),
            can_pause: sc_capture::record::can_pause(),
        });
    }
    state.active.store(true, Ordering::SeqCst);
    if let Err(e) = open_bar(app, &screen, rect) {
        eprintln!("recording bar: {}", e.message);
    }
    // 3. until stopped; a pause ends the recorder's segment, resuming starts a new one
    let dest = destination(app);
    let saved = dest.clone();
    let (app, clock, pause) = (app.clone(), state.clock.clone(), state.pause.clone());
    blocking(move || {
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Ok(None);
            }
            if stop.load(Ordering::SeqCst) {
                break;
            }
            let paused = pause.load(Ordering::SeqCst);
            if paused && !rec.is_paused() {
                set_phase(&app, &clock, Phase::Pausing);
                rec.pause().map_err(capture_error)?;
                set_phase(&app, &clock, Phase::Paused);
            } else if !paused && rec.is_paused() {
                set_phase(&app, &clock, Phase::Resuming);
                if let Err(e) = rec.resume() {
                    // keep what was recorded so far
                    eprintln!("recording could not resume: {e}");
                    break;
                }
                set_phase(&app, &clock, Phase::Recording);
            }
            if rec.has_exited() {
                return Err(capture_error(rec.failure("stopped recording")));
            }
            std::thread::sleep(POLL);
        }
        set_phase(&app, &clock, Phase::Stopping);
        rec.finish(&dest, |parts, d| {
            sc_engine::concat_videos(parts, d).map_err(|e| e.to_string())
        })
        .map_err(capture_error)?;
        Ok(Some(()))
    })
    .await
    .map(|done| done.map(|()| saved.to_string_lossy().into_owned()))
}

/// Sleeps without holding an async worker.
async fn pause(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

/// A region overlay's answer: the dragged rectangle (CSS pixels of that overlay), or `None` when dismissed.
#[tauri::command]
pub fn record_region_picked(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
    rect: Option<CssRect>,
) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let origin = window
        .inner_position()
        .map(|p| (p.x as f64, p.y as f64))
        .unwrap_or((0.0, 0.0));
    let picked = rect.and_then(|r| {
        let i = overlay_index(window.label(), REGION_PREFIX)?;
        Some((i, css_to_phys(r, origin, scale)))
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

/// What is missing for screen recording on this machine, and how to install it.
#[tauri::command]
pub fn record_setup() -> sc_capture::record::Setup {
    sc_capture::record::setup()
}

/// Installs the missing recording tools where the app can (Windows, with winget). Resolves when done; the caller
/// then reads the capabilities again.
#[tauri::command]
pub async fn install_record_tools() -> Result<(), CmdError> {
    blocking(|| {
        // not cancellable from the UI: closing the sheet leaves the install running
        let never = AtomicBool::new(false);
        sc_capture::record::install_tools(&never).map_err(capture_error)
    })
    .await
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
    fn intersection() {
        let a = PhysRect {
            x: 0.0,
            y: 0.0,
            w: 10.0,
            h: 10.0,
            scale: 1.0,
        };
        assert!(a.intersects(&PhysRect {
            x: 5.0,
            y: 5.0,
            w: 10.0,
            h: 10.0,
            scale: 1.0
        }));
        assert!(!a.intersects(&PhysRect {
            x: 10.0,
            y: 0.0,
            w: 5.0,
            h: 5.0,
            scale: 1.0
        }));
    }

    /// Records two segments with a pause in between and joins them as the app does. Needs the Screen Recording
    /// permission for the terminal: `cargo test -p sc-app -- --ignored paused_recording`.
    #[cfg(target_os = "macos")]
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
        let mut rec = sc_capture::record::start(area, &never).unwrap().unwrap();
        std::thread::sleep(Duration::from_millis(1200));
        rec.pause().unwrap();
        std::thread::sleep(Duration::from_millis(1500));
        rec.resume().unwrap();
        std::thread::sleep(Duration::from_millis(1200));
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("joined.mov");
        rec.finish(&dest, |parts, d| {
            sc_engine::concat_videos(parts, d).map_err(|e| e.to_string())
        })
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
