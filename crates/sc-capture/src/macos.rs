//! macOS: `/usr/sbin/screencapture` plus CoreGraphics for permission and the display under the mouse.

use std::ffi::OsString;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use image::RgbaImage;

use crate::record::Rect;
use crate::util::{
    DisplayRect, display_index_at, screencapture_args, screencapture_rect_args, wait_child,
};
use crate::{CaptureError, CaptureMode, Permission};

const TOOL: &str = "/usr/sbin/screencapture";
const POLL: Duration = Duration::from_millis(50);
const MAX_DISPLAYS: usize = 16;

#[repr(C)]
#[derive(Clone, Copy)]
pub(crate) struct CGPoint {
    pub(crate) x: f64,
    pub(crate) y: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize {
    width: f64,
    height: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
    fn CGGetActiveDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> CGRect;
    fn CGEventCreate(source: *const std::ffi::c_void) -> *mut std::ffi::c_void;
    fn CGEventGetLocation(event: *const std::ffi::c_void) -> CGPoint;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRelease(cf: *const std::ffi::c_void);
}

/// Whether the app runs in the App Sandbox (macOS sets this variable for every sandboxed process).
pub(crate) fn sandboxed() -> bool {
    std::env::var_os("APP_SANDBOX_CONTAINER_ID").is_some()
}

pub(crate) fn permission() -> Permission {
    // SAFETY: plain C call without arguments.
    if unsafe { CGPreflightScreenCaptureAccess() } {
        Permission::Granted
    } else {
        Permission::Denied
    }
}

pub(crate) fn request_permission() -> Permission {
    // SAFETY: plain C call without arguments; shows the system prompt at most once per app.
    unsafe { CGRequestScreenCaptureAccess() };
    permission()
}

pub(crate) fn open_permission_settings() -> Result<(), CaptureError> {
    let status = Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
        .status()
        .map_err(|e| CaptureError::Failed(format!("cannot open System Settings: {e}")))?;
    if status.success() {
        Ok(())
    } else {
        Err(CaptureError::Failed(format!(
            "opening System Settings failed ({status})"
        )))
    }
}

/// Mouse position in global points (origin top-left), or `None` when unavailable.
pub(crate) fn cursor_location() -> Option<CGPoint> {
    // SAFETY: CGEventCreate(NULL) returns an owned event (or null), released below.
    unsafe {
        let ev = CGEventCreate(std::ptr::null());
        if ev.is_null() {
            return None;
        }
        let p = CGEventGetLocation(ev);
        CFRelease(ev);
        Some(p)
    }
}

pub(crate) fn active_displays() -> Vec<DisplayRect> {
    let mut ids = [0u32; MAX_DISPLAYS];
    let mut count = 0u32;
    // SAFETY: `ids` has room for MAX_DISPLAYS entries; `count` receives the number written.
    let err = unsafe { CGGetActiveDisplayList(MAX_DISPLAYS as u32, ids.as_mut_ptr(), &mut count) };
    if err != 0 {
        return Vec::new();
    }
    ids.iter()
        .take((count as usize).min(MAX_DISPLAYS))
        .map(|&id| {
            // SAFETY: id comes from CGGetActiveDisplayList.
            let r = unsafe { CGDisplayBounds(id) };
            DisplayRect {
                x: r.origin.x,
                y: r.origin.y,
                w: r.size.width,
                h: r.size.height,
            }
        })
        .collect()
}

/// The display under the mouse, in global points (the main one when there is none there).
pub(crate) fn screen_rect() -> Option<Rect> {
    let displays = active_displays();
    let under = cursor_location().and_then(|p| {
        displays
            .iter()
            .find(|d| p.x >= d.x && p.x < d.x + d.w && p.y >= d.y && p.y < d.y + d.h)
    });
    under.or(displays.first()).map(|d| Rect {
        x: d.x,
        y: d.y,
        w: d.w,
        h: d.h,
    })
}

fn display_under_mouse() -> Option<u32> {
    let p = cursor_location()?;
    display_index_at(&active_displays(), p.x, p.y)
}

pub(crate) fn capture(
    mode: CaptureMode,
    cancel: &AtomicBool,
) -> Result<Option<RgbaImage>, CaptureError> {
    if permission() != Permission::Granted {
        return Err(CaptureError::PermissionDenied);
    }
    let display = if mode == CaptureMode::Screen {
        display_under_mouse()
    } else {
        None
    };
    run_tool(mode, cancel, |out| screencapture_args(mode, display, out))
}

/// `screencapture -R`: a rectangle in global points, as it is on screen now.
pub(crate) fn capture_rect(rect: Rect, cancel: &AtomicBool) -> Result<RgbaImage, CaptureError> {
    if permission() != Permission::Granted {
        return Err(CaptureError::PermissionDenied);
    }
    // nothing is picked, as for a screen: no image is an error, not a dismissed picker
    run_tool(CaptureMode::Screen, cancel, |out| {
        screencapture_rect_args(rect, out)
    })?
    .ok_or_else(|| CaptureError::Failed("screencapture produced no image".into()))
}

/// Runs `screencapture` with the arguments `args` gives for its output file, and reads that file.
fn run_tool(
    mode: CaptureMode,
    cancel: &AtomicBool,
    args: impl FnOnce(&Path) -> Vec<OsString>,
) -> Result<Option<RgbaImage>, CaptureError> {
    // Private directory (0700); the PNG inside is created by the tool and removed with the directory.
    let dir = tempfile::Builder::new()
        .prefix("sc-capture-")
        .tempdir()
        .map_err(|e| CaptureError::Failed(format!("cannot create a temporary folder: {e}")))?;
    let out = dir.path().join("capture.png");
    let mut child = Command::new(TOOL)
        .args(args(&out))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                CaptureError::Unavailable("screencapture is missing".into())
            } else {
                CaptureError::Failed(format!("cannot start screencapture: {e}"))
            }
        })?;
    let ok = wait_child(&mut child, cancel, POLL)?;
    read_output(mode, ok, &out)
}

/// A missing or empty file after an interactive run means the user canceled.
fn read_output(
    mode: CaptureMode,
    exited_ok: bool,
    out: &Path,
) -> Result<Option<RgbaImage>, CaptureError> {
    let has_file = std::fs::metadata(out).is_ok_and(|m| m.len() > 0);
    if !has_file {
        return if mode == CaptureMode::Screen {
            Err(CaptureError::Failed(if exited_ok {
                "screencapture produced no image".into()
            } else {
                "screencapture failed".into()
            }))
        } else {
            Ok(None)
        };
    }
    let img = image::open(out)
        .map_err(|e| CaptureError::Failed(format!("cannot read the capture: {e}")))?;
    Ok(Some(img.into_rgba8()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_is_cancel_for_pickers() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("none.png");
        assert!(
            read_output(CaptureMode::Region, true, &out)
                .unwrap()
                .is_none()
        );
        assert!(
            read_output(CaptureMode::Window, false, &out)
                .unwrap()
                .is_none()
        );
        assert!(read_output(CaptureMode::Screen, true, &out).is_err());
    }

    #[test]
    fn reads_png_output() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("c.png");
        RgbaImage::from_pixel(3, 2, image::Rgba([9, 8, 7, 255]))
            .save(&out)
            .unwrap();
        let img = read_output(CaptureMode::Screen, true, &out)
            .unwrap()
            .unwrap();
        assert_eq!(img.dimensions(), (3, 2));
        assert_eq!(img.get_pixel(0, 0).0, [9, 8, 7, 255]);
    }

    #[test]
    fn display_list_is_sane() {
        // Headless CI may report none; when present the origin display exists.
        for d in active_displays() {
            assert!(d.w > 0.0 && d.h > 0.0);
        }
    }
}
