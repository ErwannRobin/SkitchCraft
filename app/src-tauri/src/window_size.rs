//! The size workspace windows open at: the last one the user chose, else a default, both fitted to the screen.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, Window};

/// Size of a first window, logical px.
const DEFAULT: (f64, f64) = (800.0, 600.0);
/// `min_inner_size` of workspace windows; a smaller window is something else (minimized, a tool bar).
pub(crate) const MIN: (f64, f64) = (800.0, 600.0);
/// Largest share of the screen's usable area a window takes when it opens.
const MAX_SHARE: f64 = 0.85;
/// Sizes this close to the opening one are not the user's (rounding, the one-point repaint nudge).
const SAME: f64 = 2.0;
const FILE: &str = "window-size.json";

/// Managed in `lib.rs`.
#[derive(Default)]
pub struct WindowSize(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    /// The size the user last gave a workspace window.
    chosen: Option<(f64, f64)>,
    /// The size each window opened at, by label.
    opened: HashMap<String, (f64, f64)>,
}

fn lock(s: &WindowSize) -> std::sync::MutexGuard<'_, Inner> {
    s.0.lock().unwrap_or_else(|e| e.into_inner())
}

/// `chosen` (else the default) within the screen's usable area `area` (logical px), never below the minimum.
fn fit(chosen: Option<(f64, f64)>, area: Option<(f64, f64)>) -> (f64, f64) {
    let (w, h) = chosen.unwrap_or(DEFAULT);
    let (max_w, max_h) = area.map_or((f64::MAX, f64::MAX), |(aw, ah)| {
        (aw * MAX_SHARE, ah * MAX_SHARE)
    });
    (w.min(max_w).max(MIN.0), h.min(max_h).max(MIN.1))
}

/// Whether a window of `size` is one to remember: not minimized, not filling the screen, not as it opened.
fn worth_keeping(size: (f64, f64), opened: Option<(f64, f64)>, area: Option<(f64, f64)>) -> bool {
    let too_small = size.0 < MIN.0 || size.1 < MIN.1;
    let fills = area.is_some_and(|a| size.0 >= a.0 - SAME && size.1 >= a.1 - SAME);
    let untouched =
        opened.is_some_and(|o| (size.0 - o.0).abs() <= SAME && (size.1 - o.1).abs() <= SAME);
    !too_small && !fills && !untouched
}

fn logical_area(m: &tauri::Monitor) -> (f64, f64) {
    let s = m.work_area().size.to_logical::<f64>(m.scale_factor());
    (s.width, s.height)
}

fn file(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_data_dir().ok()?.join(FILE))
}

/// Reads the remembered size. Called once from setup, before a window is sized.
pub fn load(app: &AppHandle) {
    let saved = file(app)
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice::<(f64, f64)>(&b).ok());
    if let Some(state) = app.try_state::<WindowSize>() {
        lock(&state).chosen = saved;
    }
}

/// Writes the remembered size (a window closed, the app quits).
pub fn save(app: &AppHandle) {
    let Some(state) = app.try_state::<WindowSize>() else {
        return;
    };
    let Some(size) = lock(&state).chosen else {
        return;
    };
    let Some(path) = file(app) else {
        return;
    };
    let written = serde_json::to_vec(&size)
        .map_err(std::io::Error::from)
        .and_then(|b| std::fs::write(&path, b));
    if let Err(e) = written {
        log::warn!("window size not saved: {e}");
    }
}

/// The size the window `label` is about to open at.
pub fn opening(app: &AppHandle, label: &str) -> (f64, f64) {
    let area = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| logical_area(&m));
    let Some(state) = app.try_state::<WindowSize>() else {
        return fit(None, area);
    };
    let mut inner = lock(&state);
    let size = fit(inner.chosen, area);
    inner.opened.insert(label.to_owned(), size);
    size
}

/// A workspace window was resized.
pub fn resized(window: &Window, size: tauri::PhysicalSize<u32>) {
    let Some(state) = window.try_state::<WindowSize>() else {
        return;
    };
    if window.is_fullscreen().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
        return;
    }
    let Ok(scale) = window.scale_factor() else {
        return;
    };
    let s = size.to_logical::<f64>(scale);
    let size = (s.width, s.height);
    let area = window
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| logical_area(&m));
    let mut inner = lock(&state);
    if worth_keeping(size, inner.opened.get(window.label()).copied(), area) {
        inner.chosen = Some(size);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opening_size_fits_the_screen() {
        assert_eq!(fit(None, None), DEFAULT);
        assert_eq!(fit(None, Some((2560.0, 1400.0))), DEFAULT);
        assert_eq!(
            fit(Some((1600.0, 1000.0)), Some((2560.0, 1400.0))),
            (1600.0, 1000.0)
        );
        // a size remembered on a bigger screen is cut to this one
        assert_eq!(
            fit(Some((1600.0, 1000.0)), Some((1200.0, 800.0))),
            (1020.0, 680.0)
        );
        // never below the minimum, even on a tiny screen
        assert_eq!(fit(None, Some((800.0, 480.0))), MIN);
    }

    #[test]
    fn only_sizes_the_user_chose_are_kept() {
        let area = Some((1440.0, 870.0));
        let opened = Some((960.0, 640.0));
        assert!(worth_keeping((900.0, 650.0), opened, area));
        assert!(!worth_keeping((961.0, 640.0), opened, area));
        assert!(!worth_keeping((1440.0, 870.0), opened, area));
        assert!(!worth_keeping((400.0, 60.0), opened, area));
    }
}
