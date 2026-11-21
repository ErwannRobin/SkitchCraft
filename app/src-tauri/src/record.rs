//! Screen recording (video capture) commands.
//!
//! `record_screen` runs the whole recording and resolves with the saved video's path when it ends:
//! 1. the area: the monitor under the pointer (`screen`), or a region dragged on the `rec-region` overlay window
//!    (`record_region_picked`); on Wayland the system picker (`slurp`) instead;
//! 2. the recorder process (`sc_capture::record`), with a small always-on-top `rec-bar` window (Stop, Discard) that
//!    is kept out of the recording where the OS allows it;
//! 3. `stop_recording` (the bar, the main window's status, or any global capture shortcut) saves the video into
//!    `<Videos>/SkitchCraft/`; `cancel_recording` discards it.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use sc_capture::CaptureMode;
use sc_capture::record::{Area, Rect};
use serde::Deserialize;
use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::capture::capture_error;
use crate::commands::blocking;
use crate::error::CmdError;

/// Label of the region picker overlay window.
pub const REGION_LABEL: &str = "rec-region";
/// Label of the recording control bar window.
pub const BAR_LABEL: &str = "rec-bar";
/// Time for the hidden window to leave the screen before recording.
const HIDE_DELAY: Duration = Duration::from_millis(250);
const POLL: Duration = Duration::from_millis(50);
/// Size of the control bar (logical pixels).
const BAR_SIZE: (f64, f64) = (248.0, 44.0);

/// True for the helper windows of a recording (they never receive app-level events).
pub fn is_helper(label: &str) -> bool {
    label.starts_with("rec-")
}

/// One recording at a time.
#[derive(Default)]
pub struct RecordState {
    busy: AtomicBool,
    /// The recorder runs (a shortcut stops it instead of starting a capture).
    active: AtomicBool,
    stop: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    /// Where the overlay sends the dragged region (physical pixels), `None` when dismissed.
    picked: Mutex<Option<Sender<Option<PhysRect>>>>,
}

/// Clears the state when the command ends, whatever path it takes.
struct Reset<'a>(&'a RecordState);

impl Drop for Reset<'_> {
    fn drop(&mut self) {
        self.0.active.store(false, Ordering::SeqCst);
        if let Ok(mut p) = self.0.picked.lock() {
            *p = None;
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
        let s = if cfg!(target_os = "macos") {
            self.scale.max(0.1)
        } else {
            1.0
        };
        Area::Rect(Rect {
            x: self.x / s,
            y: self.y / s,
            w: self.w / s,
            h: self.h / s,
        })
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

/// Opens the transparent region picker over the whole monitor.
fn open_region_picker(app: &AppHandle, monitor: &tauri::Monitor) -> Result<(), CmdError> {
    if let Some(old) = app.get_webview_window(REGION_LABEL) {
        let _ = old.destroy();
    }
    let w = WebviewWindowBuilder::new(app, REGION_LABEL, WebviewUrl::default())
        .title("Record a region")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()
        .map_err(window_error)?;
    let _ = w.set_position(*monitor.position());
    let _ = w.set_size(*monitor.size());
    let _ = w.show();
    let _ = w.set_focus();
    Ok(())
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
    let _ = w.set_position(PhysicalPosition::new(
        bar.x.round() as i32,
        bar.y.round() as i32,
    ));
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

/// Waits for the overlay's answer, polling `cancel`.
fn wait_pick(rx: Receiver<Option<PhysRect>>, cancel: &AtomicBool) -> Option<PhysRect> {
    loop {
        if cancel.load(Ordering::SeqCst) {
            return None;
        }
        match rx.recv_timeout(POLL) {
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
    close(&app, REGION_LABEL);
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
    // 1. the area
    let (area, rect) = if !sc_capture::record::rect_from_app() {
        (Area::Pick(mode), None)
    } else if mode == CaptureMode::Screen {
        (screen.to_area(), Some(screen))
    } else {
        let (tx, rx) = channel();
        *state
            .picked
            .lock()
            .map_err(|_| CmdError::new("io", "state lock poisoned"))? = Some(tx);
        open_region_picker(app, monitor)?;
        let c = cancel.clone();
        let picked = blocking(move || Ok(wait_pick(rx, &c))).await?;
        close(app, REGION_LABEL);
        let Some(r) = picked.filter(|r| r.w >= 2.0 && r.h >= 2.0) else {
            return Ok(None);
        };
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
    state.active.store(true, Ordering::SeqCst);
    if let Err(e) = open_bar(app, &screen, rect) {
        eprintln!("recording bar: {}", e.message);
    }
    // 3. until stopped
    let dest = destination(app);
    let saved = dest.clone();
    blocking(move || {
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Ok(None);
            }
            if stop.load(Ordering::SeqCst) {
                break;
            }
            if rec.has_exited() {
                return Err(capture_error(rec.failure("stopped recording")));
            }
            std::thread::sleep(POLL);
        }
        rec.finish(&dest).map_err(capture_error)?;
        Ok(Some(()))
    })
    .await
    .map(|done| done.map(|()| saved.to_string_lossy().into_owned()))
}

/// Sleeps without holding an async worker.
async fn pause(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

/// The overlay's answer: the dragged rectangle (CSS pixels of the overlay), or `None` when dismissed.
#[tauri::command]
pub fn record_region_picked(
    window: WebviewWindow,
    state: tauri::State<'_, RecordState>,
    rect: Option<CssRect>,
) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let origin = window
        .inner_position()
        .map(|p| (p.x as f64, p.y as f64))
        .unwrap_or((0.0, 0.0));
    let picked = rect.map(|r| css_to_phys(r, origin, scale));
    if let Some(tx) = state.picked.lock().ok().and_then(|mut p| p.take()) {
        let _ = tx.send(picked);
    }
    let _ = window.hide();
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
pub fn stop_recording(state: tauri::State<'_, RecordState>) {
    state.stop.store(true, Ordering::SeqCst);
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
        assert!(is_helper(BAR_LABEL) && is_helper(REGION_LABEL));
        assert!(!is_helper("main") && !is_helper("w2"));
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

    #[test]
    fn pick_waits_and_cancels() {
        let (tx, rx) = channel();
        tx.send(None).unwrap();
        assert_eq!(wait_pick(rx, &AtomicBool::new(false)), None);
        let (_tx, rx) = channel::<Option<PhysRect>>();
        assert_eq!(wait_pick(rx, &AtomicBool::new(true)), None);
    }
}
