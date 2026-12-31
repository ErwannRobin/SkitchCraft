//! Screen capture and clipboard image input.
//!
//! Contract: `docs/p0-completion.md`, section "sc-capture". Independent of Tauri: the app crate hides and
//! shows its windows around [`capture`] and turns the returned pixels into a document.
//!
//! - macOS: `/usr/sbin/screencapture` (the system's own region/window picker), Screen Recording
//!   permission through CoreGraphics (`CGPreflightScreenCaptureAccess` / `CGRequestScreenCaptureAccess`).
//! - Windows: GDI capture of the monitor under the cursor (`Screen`); the system Snipping overlay
//!   (`ms-screenclip:`) plus the clipboard for `Window` and `Region`.
//! - Linux: the desktop's screenshot tool found on `PATH` (spectacle, gnome-screenshot, grim + slurp,
//!   maim, scrot or ImageMagick `import`); see `linux.rs`.
//! - Elsewhere: [`CaptureError::Unavailable`].
//!
//! A region picked by the app itself (so that it can be captured again) is captured with [`capture_rect`].
//! Scrolling capture (macOS): [`scroll`].

use std::sync::atomic::AtomicBool;

mod clipboard;
#[cfg(target_os = "macos")]
mod cursor_mac;
pub mod follow;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
pub mod record;
#[cfg(target_os = "macos")]
mod screen_mac;
pub mod scroll;
#[cfg(target_os = "macos")]
mod scroll_mac;
pub mod sized;
#[cfg(target_os = "macos")]
mod sound_mac;
#[cfg(windows)]
mod sound_win;
mod util;
#[cfg(target_os = "linux")]
mod wayland;
pub mod window_list;
#[cfg(windows)]
mod windows;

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
    /// `"macos" | "windows" | "linux" | "other"`.
    pub platform: &'static str,
    /// Supported modes (empty = capture unavailable).
    pub modes: Vec<CaptureMode>,
    /// True when [`capture`] asks with the operating system's own picker UI (by choice, or where [`picks_in_app`] is false).
    pub system_picker: bool,
    /// True when the app can pick what to capture on its own overlays ([`picks_in_app`]).
    pub app_picker: bool,
    /// Human-readable caveats shown in Settings.
    pub notes: Vec<String>,
    /// Modes that can be recorded as a video (empty = screen recording unavailable).
    pub video_modes: Vec<CaptureMode>,
    /// True when the area of a recording is picked with the system's tool (Wayland: `slurp`), false when the app
    /// shows its own region picker.
    pub video_system_picker: bool,
    /// True when a recording can include the microphone.
    pub video_audio: bool,
    /// True when a recording can include the computer's own sound (what its speakers play).
    pub video_system_audio: bool,
    /// True when a recording can leave the pointer out (hidden, or drawn big by the app instead).
    pub video_hide_pointer: bool,
    /// True when the recording of a window follows it, without the windows over it ([`record::follows_windows`]).
    pub video_window_follow: bool,
    /// True when another app's window can be resized and captured at an exact size ([`sized`]).
    pub sized_window: bool,
    /// True when an area can be captured as one tall picture while the user scrolls it ([`scroll`]).
    pub scroll_capture: bool,
}

/// Capture failures.
#[derive(Debug, thiserror::Error)]
pub enum CaptureError {
    /// macOS Screen Recording permission is missing.
    #[error("screen recording permission is not granted")]
    PermissionDenied,
    /// Not supported here (OS too old, missing system tool).
    #[error("capture unavailable: {0}")]
    Unavailable(String),
    /// The cancel flag was raised.
    #[error("cancelled")]
    Cancelled,
    /// The system does not let this app resize other apps' windows (macOS: Accessibility access is missing).
    #[error("this app may not resize other apps' windows")]
    ResizeDenied,
    /// Anything else (tool failed, unreadable output, OS error).
    #[error("capture failed: {0}")]
    Failed(String),
}

/// The part of [`Capabilities`] that the menus and the shortcuts need.
#[derive(Debug, Clone)]
pub struct AvailableModes {
    /// See [`Capabilities::platform`].
    pub platform: &'static str,
    /// See [`Capabilities::modes`].
    pub modes: Vec<CaptureMode>,
    /// See [`Capabilities::video_modes`].
    pub video_modes: Vec<CaptureMode>,
}

/// The capture modes of this machine. Never runs ffmpeg (it only looks for the file), so the main thread may call it.
pub fn available_modes() -> AvailableModes {
    let c = image_capabilities();
    AvailableModes {
        platform: c.platform,
        modes: c.modes,
        video_modes: record::modes().0,
    }
}

/// Capabilities of this machine. Slow on Windows and Linux X11 (it runs ffmpeg to know what that can do): call it off
/// the main thread, or use [`available_modes`].
pub fn capabilities() -> Capabilities {
    let mut c = image_capabilities();
    let (video_modes, note) = record::modes();
    c.notes.extend(note);
    c.video_modes = video_modes;
    c.app_picker = !c.modes.is_empty() && picks_in_app();
    c.video_system_picker = !record::rect_from_app();
    c.video_audio = !c.video_modes.is_empty() && record::audio_available();
    c.video_system_audio = !c.video_modes.is_empty() && record::system_audio_available();
    c.video_hide_pointer = !c.video_modes.is_empty() && record::can_hide_pointer();
    c.video_window_follow =
        c.video_modes.contains(&CaptureMode::Window) && record::follows_windows();
    c.sized_window = !c.modes.is_empty() && sized::available();
    c.scroll_capture = !c.modes.is_empty() && scroll::available();
    c
}

/// What is missing for screenshots here, and how to install it. Only Linux can miss something: its captures use the
/// desktop's screenshot tool.
pub fn capture_setup() -> record::Setup {
    #[cfg(target_os = "linux")]
    {
        linux::setup()
    }
    #[cfg(not(target_os = "linux"))]
    {
        record::Setup {
            missing: Vec::new(),
            command: None,
            download_url: None,
            blocked: false,
        }
    }
}

fn image_capabilities() -> Capabilities {
    #[cfg(target_os = "macos")]
    {
        Capabilities {
            platform: "macos",
            modes: vec![
                CaptureMode::Screen,
                CaptureMode::Window,
                CaptureMode::Region,
            ],
            system_picker: true,
            app_picker: false,
            notes: vec![
                "Screen Recording permission is required to see other apps' windows.".into(),
            ],
            video_modes: Vec::new(),
            video_system_picker: false,
            video_audio: false,
            video_system_audio: false,
            video_hide_pointer: false,
            video_window_follow: false,
            sized_window: false,
            scroll_capture: false,
        }
    }
    #[cfg(windows)]
    {
        Capabilities {
            platform: "windows",
            modes: vec![CaptureMode::Screen, CaptureMode::Window, CaptureMode::Region],
            system_picker: true,
            app_picker: false,
            notes: vec![
                "The system's own tool for a window or a region is the Windows snipping overlay, which offers its own modes."
                    .into(),
                "Its captures pass through the clipboard and replace its content.".into(),
            ],
            video_modes: Vec::new(),
            video_system_picker: false,
            video_audio: false,
            video_system_audio: false,
            video_hide_pointer: false,
            video_window_follow: false,
            sized_window: false,
            scroll_capture: false,
        }
    }
    #[cfg(target_os = "linux")]
    {
        let found = linux::available();
        let mut tools: Vec<&str> = Vec::new();
        for (_, t) in &found {
            if !tools.contains(&t.exe()) {
                tools.push(t.exe());
            }
        }
        let notes = if found.is_empty() {
            vec![
                "No screenshot tool was found. Install one of: spectacle (KDE), gnome-screenshot (GNOME), grim and slurp (Sway, Hyprland), maim or scrot (X11)."
                    .into(),
            ]
        } else {
            vec![format!("Captures use {}.", tools.join(", "))]
        };
        let mut notes = notes;
        if linux::session() == linux::Session::Wayland {
            notes.push(
                "On Wayland, global shortcuts may only work while this window is focused.".into(),
            );
        }
        Capabilities {
            platform: "linux",
            modes: found.into_iter().map(|(m, _)| m).collect(),
            system_picker: true,
            app_picker: false,
            notes,
            video_modes: Vec::new(),
            video_system_picker: false,
            video_audio: false,
            video_system_audio: false,
            video_hide_pointer: false,
            video_window_follow: false,
            sized_window: false,
            scroll_capture: false,
        }
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        Capabilities {
            platform: "other",
            modes: Vec::new(),
            system_picker: false,
            app_picker: false,
            notes: vec!["Screen capture is not available on this platform.".into()],
            video_modes: Vec::new(),
            video_system_picker: false,
            video_audio: false,
            video_system_audio: false,
            video_hide_pointer: false,
            video_window_follow: false,
            sized_window: false,
            scroll_capture: false,
        }
    }
}

/// Current permission state (never prompts).
pub fn permission() -> Permission {
    #[cfg(target_os = "macos")]
    {
        macos::permission()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Permission::NotNeeded
    }
}

/// Asks the OS for permission (macOS shows its prompt once per app), then returns the current state.
pub fn request_permission() -> Permission {
    #[cfg(target_os = "macos")]
    {
        macos::request_permission()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Permission::NotNeeded
    }
}

/// Opens the OS settings page where the permission is granted (macOS: Privacy & Security → Screen Recording).
pub fn open_permission_settings() -> Result<(), CaptureError> {
    #[cfg(target_os = "macos")]
    {
        macos::open_permission_settings()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(CaptureError::Unavailable(
            "this platform has no screen recording permission".into(),
        ))
    }
}

/// Captures pixels. `Ok(None)` means the user dismissed the picker. Blocks until done; polls `cancel`.
pub fn capture(mode: CaptureMode, cancel: &AtomicBool) -> Result<Option<RgbaImage>, CaptureError> {
    #[cfg(target_os = "macos")]
    {
        macos::capture(mode, cancel)
    }
    #[cfg(windows)]
    {
        windows::capture(mode, cancel)
    }
    #[cfg(target_os = "linux")]
    {
        linux::capture(mode, cancel)
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        let _ = (mode, cancel);
        Err(CaptureError::Unavailable(
            "screen capture is not available on this platform".into(),
        ))
    }
}

/// True when the app picks a region, a window or a screen on its own overlays, and captures it with [`capture_rect`] or
/// [`capture_window`]. False where only the system's picker works (Wayland, X11 without a compositor): [`capture`] then
/// asks for it.
pub fn picks_in_app() -> bool {
    #[cfg(target_os = "linux")]
    {
        linux::whole_desktop_tool().is_some() && linux::composited()
    }
    #[cfg(not(target_os = "linux"))]
    {
        cfg!(any(target_os = "macos", windows))
    }
}

/// Captures a window picked by the app: `id` (as [`window_list`] gives it) and `rect`, where it is on screen. macOS: the
/// window alone, without its shadow, even behind other windows. Elsewhere: that part of the screen, as it is now.
pub fn capture_window(
    id: u64,
    rect: record::Rect,
    cancel: &AtomicBool,
) -> Result<RgbaImage, CaptureError> {
    #[cfg(target_os = "macos")]
    {
        let _ = (rect, cancel);
        if permission() != Permission::Granted {
            return Err(CaptureError::PermissionDenied);
        }
        sized::grab_window(id)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = id;
        capture_rect(rect, cancel)
    }
}

/// Captures a rectangle of the desktop as it is on screen now, without the mouse pointer. Blocks until done; polls
/// `cancel`.
pub fn capture_rect(rect: record::Rect, cancel: &AtomicBool) -> Result<RgbaImage, CaptureError> {
    #[cfg(target_os = "macos")]
    {
        macos::capture_rect(rect, cancel)
    }
    #[cfg(windows)]
    {
        let _ = cancel;
        windows::capture_rect(rect)
    }
    #[cfg(target_os = "linux")]
    {
        linux::capture_rect(rect, cancel)
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        let _ = (rect, cancel);
        Err(CaptureError::Unavailable(
            "screen capture is not available on this platform".into(),
        ))
    }
}

/// True when the app knows where its windows are on screen, so a capture of the display can be cropped to one of
/// them. Wayland hides window positions from applications.
pub fn window_positions_known() -> bool {
    #[cfg(target_os = "linux")]
    {
        linux::session() != linux::Session::Wayland
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

/// The image on the clipboard, if any (`Ok(None)` when the clipboard holds no image).
pub fn clipboard_image() -> Result<Option<RgbaImage>, CaptureError> {
    clipboard::image()
}

/// The files on the clipboard (copied in the Finder or Explorer), checked before its image: a copied file also puts
/// its icon on the clipboard as a picture. Empty when the clipboard holds no file.
pub fn clipboard_files() -> Result<Vec<std::path::PathBuf>, CaptureError> {
    clipboard::files()
}

/// Local time as `YYYY-MM-DD at HH.MM.SS`, for naming captured documents.
pub fn local_timestamp() -> String {
    chrono::Local::now()
        .format("%Y-%m-%d at %H.%M.%S")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamp_shape() {
        let t = local_timestamp();
        assert_eq!(t.len(), "2026-01-02 at 03.04.05".len());
        assert_eq!(&t[10..14], " at ");
    }

    #[test]
    fn json_names() {
        assert_eq!(
            serde_json::to_string(&CaptureMode::Region).unwrap(),
            "\"region\""
        );
    }

    #[test]
    fn available_modes_agree_with_the_capabilities() {
        let (a, c) = (available_modes(), capabilities());
        assert_eq!(a.platform, c.platform);
        assert_eq!(a.modes, c.modes);
        assert_eq!(a.video_modes, c.video_modes);
    }

    #[test]
    fn capabilities_match_platform() {
        let c = capabilities();
        if c.platform == "other" {
            assert!(c.modes.is_empty());
        }
        // Linux may have no screenshot tool installed: then a note says what to install.
        if c.modes.is_empty() {
            assert!(!c.notes.is_empty());
        }
    }
}
