//! Screen capture and clipboard paste commands. Owner: capture agent.
//! Contract: `docs/p0-completion.md`, sections "vw-capture" and "Commands: capture".

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{Manager, WebviewWindow};
use vw_capture::{Capabilities, CaptureError, CaptureMode, Permission};
use vw_engine::{ImageSummary, Raster};

use crate::commands::{Shared, blocking};
use crate::error::CmdError;

/// Time for the hidden window to leave the screen before capturing.
const HIDE_DELAY: Duration = Duration::from_millis(250);

/// One capture at a time; `cancel` is shared with the capture thread.
#[derive(Default)]
pub struct CaptureState {
    busy: AtomicBool,
    cancel: Arc<AtomicBool>,
}

/// Clears the busy flag when dropped, whatever path the command takes.
struct BusyGuard<'a>(&'a AtomicBool);

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Called once from `lib.rs` setup.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(CaptureState::default());
    Ok(())
}

pub(crate) fn capture_error(e: CaptureError) -> CmdError {
    let message = e.to_string();
    match e {
        CaptureError::PermissionDenied => CmdError::new("permission_denied", message),
        CaptureError::Unavailable(_) => CmdError::new("unavailable", message),
        CaptureError::Cancelled => CmdError::new("cancelled", message),
        CaptureError::Failed(_) => CmdError::new("io", message),
    }
}

#[tauri::command]
pub fn capture_capabilities() -> Capabilities {
    vw_capture::capabilities()
}

#[tauri::command]
pub fn capture_permission() -> Permission {
    vw_capture::permission()
}

#[tauri::command]
pub fn request_capture_permission() -> Permission {
    vw_capture::request_permission()
}

#[tauri::command]
pub fn open_capture_settings() -> Result<(), CmdError> {
    vw_capture::open_permission_settings().map_err(capture_error)
}

/// Registers RGBA pixels as a derived document.
fn register(
    state: &crate::state::AppState,
    img: vw_capture::RgbaImage,
    prefix: &str,
) -> Result<ImageSummary, CmdError> {
    let (width, height) = img.dimensions();
    let name = format!("{prefix} {}", vw_capture::local_timestamp());
    Ok(state.store.insert_derived(
        Raster {
            width,
            height,
            pixels: img.into_raw(),
        },
        &name,
    )?)
}

/// Captures and registers the pixels as a derived document. `Ok(None)`: the user dismissed the picker.
#[tauri::command]
pub async fn capture_screen(
    window: WebviewWindow,
    state: Shared<'_>,
    capture: tauri::State<'_, CaptureState>,
    mode: CaptureMode,
    hide_window: bool,
) -> Result<Option<ImageSummary>, CmdError> {
    if capture.busy.swap(true, Ordering::SeqCst) {
        return Err(CmdError::new("busy", "a capture is already in progress"));
    }
    let _busy = BusyGuard(&capture.busy);
    capture.cancel.store(false, Ordering::SeqCst);
    let cancel = capture.cancel.clone();
    let state = state.inner().clone();
    if hide_window {
        let _ = window.hide();
    }
    let result = blocking(move || {
        if hide_window {
            std::thread::sleep(HIDE_DELAY);
        }
        match vw_capture::capture(mode, &cancel).map_err(capture_error)? {
            Some(img) => register(&state, img, "Screenshot").map(Some),
            None => Ok(None),
        }
    })
    .await;
    if hide_window {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

#[tauri::command]
pub fn cancel_capture(capture: tauri::State<'_, CaptureState>) {
    capture.cancel.store(true, Ordering::SeqCst);
}

/// The clipboard image as a new derived document; `Ok(None)` when the clipboard holds no image.
#[tauri::command]
pub async fn paste_image(state: Shared<'_>) -> Result<Option<ImageSummary>, CmdError> {
    let state = state.inner().clone();
    blocking(
        move || match vw_capture::clipboard_image().map_err(capture_error)? {
            Some(img) => register(&state, img, "Pasted image").map(Some),
            None => Ok(None),
        },
    )
    .await
}
