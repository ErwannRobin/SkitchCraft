//! Screen capture and clipboard paste commands. Owner: capture agent.
//! Contract: `docs/p0-completion.md`, sections "vw-capture" and "Commands: capture".

use tauri::WebviewWindow;
use vw_capture::{Capabilities, CaptureError, CaptureMode, Permission};
use vw_engine::ImageSummary;

use crate::commands::Shared;
use crate::error::CmdError;

/// Called once from `lib.rs` setup (manage capture state here if needed).
pub fn setup(_app: &mut tauri::App) -> tauri::Result<()> {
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

/// Captures and registers the pixels as a derived document. `Ok(None)`: the user dismissed the picker.
#[tauri::command]
pub async fn capture_screen(
    _window: WebviewWindow,
    _state: Shared<'_>,
    _mode: CaptureMode,
    _hide_window: bool,
) -> Result<Option<ImageSummary>, CmdError> {
    Err(CmdError::new(
        "unavailable",
        "screen capture is not implemented yet",
    ))
}

#[tauri::command]
pub fn cancel_capture() {}

/// The clipboard image as a new derived document; `Ok(None)` when the clipboard holds no image.
#[tauri::command]
pub async fn paste_image(_state: Shared<'_>) -> Result<Option<ImageSummary>, CmdError> {
    Err(CmdError::new("unavailable", "paste is not implemented yet"))
}
