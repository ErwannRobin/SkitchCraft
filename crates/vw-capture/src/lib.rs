//! Screen capture and clipboard image input.
//!
//! Contract: `docs/p0-completion.md`, section "vw-capture". Independent of Tauri: the app crate hides and
//! shows its windows around [`capture`] and turns the returned pixels into a document.
//!
//! - macOS: `/usr/sbin/screencapture` (the system's own region/window picker), Screen Recording
//!   permission through CoreGraphics (`CGPreflightScreenCaptureAccess` / `CGRequestScreenCaptureAccess`).
//! - Windows: GDI capture of the monitor under the cursor (`Screen`); the system Snipping overlay
//!   (`ms-screenclip:`) plus the clipboard for `Window` and `Region`.
//! - Elsewhere: [`CaptureError::Unavailable`].

use std::sync::atomic::AtomicBool;

pub use image::RgbaImage;
use serde::{Deserialize, Serialize};

/// What to capture. JSON: `"screen" | "window" | "region"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CaptureMode {
    /// The whole display under the mouse pointer.
    Screen,
    /// One window, picked by the user.
    Window,
    /// A rectangle, dragged by the user.
    Region,
}

/// Screen-recording permission. JSON: `"granted" | "denied" | "notNeeded"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Permission {
    /// Capture will see other apps' windows.
    Granted,
    /// Not granted (or not asked yet: macOS cannot tell the two apart).
    Denied,
    /// The platform has no such permission.
    NotNeeded,
}

/// What this machine supports.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    /// `"macos" | "windows" | "other"`.
    pub platform: &'static str,
    /// Supported modes (empty = capture unavailable).
    pub modes: Vec<CaptureMode>,
    /// True when `Window`/`Region` use the operating system's own picker UI.
    pub system_picker: bool,
    /// Human-readable caveats shown in Settings.
    pub notes: Vec<String>,
}

/// Capture failures.
#[derive(Debug, thiserror::Error)]
pub enum CaptureError {
    /// macOS Screen Recording permission is missing.
    #[error("screen recording permission is not granted")]
    PermissionDenied,
    /// Not supported here (OS too old, Linux, missing system tool).
    #[error("capture unavailable: {0}")]
    Unavailable(String),
    /// The cancel flag was raised.
    #[error("cancelled")]
    Cancelled,
    /// Anything else (tool failed, unreadable output, OS error).
    #[error("capture failed: {0}")]
    Failed(String),
}

/// Capabilities of this machine.
pub fn capabilities() -> Capabilities {
    Capabilities {
        platform: if cfg!(target_os = "macos") {
            "macos"
        } else if cfg!(windows) {
            "windows"
        } else {
            "other"
        },
        modes: Vec::new(),
        system_picker: false,
        notes: vec!["not implemented yet".into()],
    }
}

/// Current permission state (never prompts).
pub fn permission() -> Permission {
    Permission::NotNeeded
}

/// Asks the OS for permission (macOS shows its prompt once per app), then returns the current state.
pub fn request_permission() -> Permission {
    permission()
}

/// Opens the OS settings page where the permission is granted (macOS: Privacy & Security → Screen Recording).
pub fn open_permission_settings() -> Result<(), CaptureError> {
    Err(CaptureError::Unavailable("not implemented yet".into()))
}

/// Captures pixels. `Ok(None)` means the user dismissed the picker. Blocks until done; polls `cancel`.
pub fn capture(
    _mode: CaptureMode,
    _cancel: &AtomicBool,
) -> Result<Option<RgbaImage>, CaptureError> {
    Err(CaptureError::Unavailable("not implemented yet".into()))
}

/// The image on the clipboard, if any (`Ok(None)` when the clipboard holds no image).
pub fn clipboard_image() -> Result<Option<RgbaImage>, CaptureError> {
    Err(CaptureError::Unavailable("not implemented yet".into()))
}
