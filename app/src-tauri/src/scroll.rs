//! Scrolling capture (macOS), once the area is picked: `sc_capture::scroll` scrolls it (or the user does, by hand),
//! grabs it and glues the grabs.
//!
//! - `rec-scroll-frame` draws a border just outside the area; clicks and the wheel go through it.
//! - `rec-scroll`, beside the area, shows the picture so far (`scroll-progress` events, `scroll_capture_info` for a
//!   panel that loaded late), Done (`scroll_capture_done`) and Cancel (`cancel_capture`). Esc cancels too.

use std::io::Cursor;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use sc_capture::record::Rect;
use sc_capture::scroll::{Mode, ScrollShot, Status, Stitcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::capture::capture_error;
use crate::commands::blocking;
use crate::error::CmdError;
use crate::record::{SCROLL_PANEL_LABEL, close_scroll_windows, open_scroll_windows};

/// Largest preview sent to the panel, in pixels (the panel shows it about half that size, on a Retina screen).
const PREVIEW: (u32, u32) = (400, 1600);
/// Time for the region pickers to leave the screen before the first grab.
const SETTLE: Duration = Duration::from_millis(150);

/// The running scrolling capture.
#[derive(Default)]
pub struct ScrollState {
    /// Raised by Done.
    done: Arc<AtomicBool>,
    /// The picture so far, for a panel that loaded after the last `scroll-progress` event.
    info: Mutex<Option<ScrollInfo>>,
}

/// The picture so far, as the panel shows it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollInfo {
    /// Size of the picture, in pixels.
    width: u32,
    height: u32,
    /// A small copy of it (`data:image/png`).
    preview: String,
    /// Who scrolls: `"auto"` (the app), `"manual"` (the user) or `"denied"` (the user, for lack of Accessibility
    /// access).
    mode: &'static str,
    /// The last grabs did not line up: the user should scroll back to where the picture ends, more slowly.
    lost: bool,
}

/// Called once from `lib.rs` setup.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(ScrollState::default());
    Ok(())
}

fn set_info(state: &ScrollState, info: Option<ScrollInfo>) {
    if let Ok(mut i) = state.info.lock() {
        *i = info;
    }
}

/// A small PNG copy of the picture so far, as a data URL (empty when it cannot be encoded).
fn preview_url(stitcher: &Stitcher) -> String {
    let img = stitcher.preview(PREVIEW.0, PREVIEW.1);
    let mut png = Vec::new();
    match img.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png) {
        Ok(()) => crate::share::data_url(&png),
        Err(_) => String::new(),
    }
}

/// Runs the capture of `area` (desktop points) until its end or Done (the picture), Cancel or Esc (`Ok(None)`). `cancel` is the
/// capture's cancel flag.
pub(crate) async fn run(
    app: &AppHandle,
    area: Rect,
    cancel: Arc<AtomicBool>,
) -> Result<Option<ScrollShot>, CmdError> {
    let state = app.state::<ScrollState>();
    state.done.store(false, Ordering::SeqCst);
    set_info(&state, None);
    if let Err(e) = open_scroll_windows(app, area) {
        close_scroll_windows(app);
        return Err(e);
    }
    let esc = crate::record::PickerKeys::register(app, SCROLL_PANEL_LABEL, cancel.clone());
    let done = state.done.clone();
    let handle = app.clone();
    let result = blocking(move || {
        std::thread::sleep(SETTLE);
        let state = handle.state::<ScrollState>();
        let mut progress = |stitcher: &Stitcher, status: Status| {
            let info = ScrollInfo {
                width: stitcher.width(),
                height: stitcher.height(),
                preview: preview_url(stitcher),
                mode: match status.mode {
                    Mode::Auto => "auto",
                    Mode::Manual => "manual",
                    Mode::Denied => "denied",
                },
                lost: status.lost,
            };
            set_info(&state, Some(info.clone()));
            let _ = handle.emit_to(SCROLL_PANEL_LABEL, "scroll-progress", info);
        };
        sc_capture::scroll::capture(area, &done, &cancel, &mut progress).map_err(capture_error)
    })
    .await;
    esc.release(app);
    close_scroll_windows(app);
    set_info(&state, None);
    result
}

/// The panel's Done: the capture ends and the picture opens.
#[tauri::command]
pub fn scroll_capture_done(state: tauri::State<'_, ScrollState>) {
    state.done.store(true, Ordering::SeqCst);
}

/// The picture so far (`None` before the first grab, or when no scrolling capture runs).
#[tauri::command]
pub fn scroll_capture_info(state: tauri::State<'_, ScrollState>) -> Option<ScrollInfo> {
    state.info.lock().ok().and_then(|i| i.clone())
}
