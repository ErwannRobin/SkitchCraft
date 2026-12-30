//! The windows on screen, front to back, for "Record a window": the app shows them on its picker overlays and
//! records the clicked one's rectangle.
//!
//! - macOS: `CGWindowListCopyWindowInfo` through JavaScript for Automation (`osascript -l JavaScript`), normal
//!   windows only (layer 0). Points, global, top-left origin: the units of [`crate::record::Rect`].
//! - Windows: `EnumWindows` (top to bottom), visible, not minimized, not cloaked, not tool windows, with a title;
//!   the frame without its invisible resize borders (DWM). Physical pixels.
//! - Linux X11: `_NET_CLIENT_LIST_STACKING` (`xprop`) and `xwininfo`. Physical pixels. Wayland: none.
//!
//! [`list`] leaves out the windows of this process (the picker overlays, the app's own windows); [`list_with_own`]
//! keeps them, so "Capture sized window" and "Record a window" can offer the app's own windows.
//!
//! Each window also carries the system's id for it, so "Capture sized window" ([`crate::sized`]) can resize and
//! capture that very window.

use serde::Serialize;

use crate::record::Rect;

/// A window on screen.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    /// Its rectangle in the recorder's units (see [`Rect`]).
    pub rect: Rect,
    /// The application's name (may be empty).
    pub app: String,
    /// The window's title (may be empty).
    pub title: String,
    /// The system's id of the window: its `CGWindowID` (macOS), `HWND` (Windows) or X11 window id (Linux).
    pub id: u64,
    /// The process that owns it (0 when unknown).
    pub pid: u32,
    /// Its app blocks screenshots of it: `NSWindow.sharingType = .none` (macOS), `SetWindowDisplayAffinity` (Windows).
    pub blocked: bool,
}

/// True when this machine can list its windows (else "Record a window" is not offered).
pub fn available() -> bool {
    #[cfg(any(target_os = "macos", windows))]
    {
        true
    }
    #[cfg(target_os = "linux")]
    {
        crate::linux::session() != crate::linux::Session::Wayland
            && crate::record::which_tool("xprop").is_some()
            && crate::record::which_tool("xwininfo").is_some()
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        false
    }
}

/// The other processes' windows on screen, front to back (empty when they cannot be listed). Tiny windows are left
/// out.
pub fn list() -> Vec<WindowInfo> {
    let me = std::process::id();
    let mut all = list_with_own();
    all.retain(|w| w.pid != me);
    all
}

/// The windows on screen, front to back, this process's own included (empty when they cannot be listed). Tiny
/// windows are left out.
pub fn list_with_own() -> Vec<WindowInfo> {
    let mut all = list_platform();
    all.retain(|w| w.rect.w >= 40.0 && w.rect.h >= 40.0);
    all
}

#[cfg(target_os = "macos")]
fn list_platform() -> Vec<WindowInfo> {
    mac_windows("$.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, 0")
}

/// macOS: the window `id`, wherever it is (on a Space that is not shown, such as the Space of an app in full screen,
/// included); `None` when it is gone.
#[cfg(target_os = "macos")]
pub(crate) fn mac_window(id: u64) -> Option<WindowInfo> {
    // 8: kCGWindowListOptionIncludingWindow, the window `id` alone
    mac_windows(&format!("8, {id}"))
        .into_iter()
        .find(|w| w.id == id)
}

/// macOS: the windows that `CGWindowListCopyWindowInfo(<args>)` gives, front to back.
#[cfg(target_os = "macos")]
fn mac_windows(args: &str) -> Vec<WindowInfo> {
    const SCRIPT: &str = r#"
ObjC.import('CoreGraphics');
ObjC.import('Foundation');
var me = $.NSProcessInfo.processInfo.processIdentifier;
var info = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(ARGS));
var out = [];
for (var i = 0; i < info.count; i++) {
  var w = info.objectAtIndex(i);
  if (ObjC.unwrap(w.objectForKey('kCGWindowLayer')) !== 0) continue;
  var b = ObjC.deepUnwrap(w.objectForKey('kCGWindowBounds'));
  out.push({ id: ObjC.unwrap(w.objectForKey('kCGWindowNumber')), pid: ObjC.unwrap(w.objectForKey('kCGWindowOwnerPID')), app: ObjC.unwrap(w.objectForKey('kCGWindowOwnerName')) || '',
    title: ObjC.unwrap(w.objectForKey('kCGWindowName')) || '', alpha: ObjC.unwrap(w.objectForKey('kCGWindowAlpha')),
    sharing: ObjC.unwrap(w.objectForKey('kCGWindowSharingState')),
    x: b.X, y: b.Y, w: b.Width, h: b.Height });
}
JSON.stringify(out);
"#;
    let script = SCRIPT.replace("ARGS", args);
    let out = std::process::Command::new("/usr/bin/osascript")
        .args(["-l", "JavaScript", "-e", &script])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output();
    match out {
        Ok(o) if o.status.success() => parse_mac(&String::from_utf8_lossy(&o.stdout)),
        _ => Vec::new(),
    }
}

/// The JSON the macOS script prints, without the invisible windows.
#[cfg_attr(not(any(target_os = "macos", test)), allow(dead_code))]
fn parse_mac(json: &str) -> Vec<WindowInfo> {
    #[derive(serde::Deserialize)]
    struct Raw {
        #[serde(default)]
        id: u64,
        pid: Option<u32>,
        #[serde(default)]
        app: String,
        #[serde(default)]
        title: String,
        alpha: Option<f64>,
        /// `kCGWindowSharingNone` is 0.
        sharing: Option<u32>,
        x: f64,
        y: f64,
        w: f64,
        h: f64,
    }
    let Ok(raw) = serde_json::from_str::<Vec<Raw>>(json.trim()) else {
        return Vec::new();
    };
    raw.into_iter()
        .filter(|r| r.alpha.is_none_or(|a| a > 0.0))
        .map(|r| WindowInfo {
            rect: Rect {
                x: r.x,
                y: r.y,
                w: r.w,
                h: r.h,
            },
            app: r.app,
            title: r.title,
            id: r.id,
            pid: r.pid.unwrap_or(0),
            blocked: r.sharing == Some(0),
        })
        .collect()
}

#[cfg(windows)]
fn list_platform() -> Vec<WindowInfo> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{
        DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GWL_EXSTYLE, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, WS_EX_TOOLWINDOW,
    };
    use windows_sys::core::BOOL;

    unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> BOOL {
        // SAFETY: `data` is the `Vec` passed to `EnumWindows` below, alive for the whole call.
        let out = unsafe { &mut *(data as *mut Vec<WindowInfo>) };
        // SAFETY: plain Win32 queries on a window handle EnumWindows gave us.
        unsafe {
            if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
                return 1;
            }
            if (GetWindowLongW(hwnd, GWL_EXSTYLE) as u32) & WS_EX_TOOLWINDOW != 0 {
                return 1;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            let mut cloaked = 0u32;
            if DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED as u32,
                &mut cloaked as *mut u32 as *mut _,
                4,
            ) == 0
                && cloaked != 0
            {
                return 1;
            }
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return 1;
            }
            let mut buf = vec![0u16; len as usize + 1];
            let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
            let title = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
            let mut r: RECT = std::mem::zeroed();
            // the visible frame, without the invisible resize borders; the window rect when DWM does not say
            if DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                &mut r as *mut RECT as *mut _,
                std::mem::size_of::<RECT>() as u32,
            ) != 0
                && GetWindowRect(hwnd, &mut r) == 0
            {
                return 1;
            }
            out.push(WindowInfo {
                rect: Rect {
                    x: r.left as f64,
                    y: r.top as f64,
                    w: (r.right - r.left) as f64,
                    h: (r.bottom - r.top) as f64,
                },
                app: String::new(),
                title,
                id: hwnd as usize as u64,
                pid,
                blocked: crate::windows::blocks_capture(hwnd as usize as u64),
            });
        }
        1
    }

    let mut out: Vec<WindowInfo> = Vec::new();
    // SAFETY: the callback only runs during this call, while `out` lives.
    unsafe {
        EnumWindows(Some(each), &mut out as *mut Vec<WindowInfo> as LPARAM);
    }
    out
}

#[cfg(target_os = "linux")]
fn list_platform() -> Vec<WindowInfo> {
    use std::process::{Command, Stdio};
    let run = |args: &[&str], exe: &str| -> Option<String> {
        let o = Command::new(exe)
            .args(args)
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .ok()?;
        o.status
            .success()
            .then(|| String::from_utf8_lossy(&o.stdout).into_owned())
    };
    let Some(stack) = run(&["-root", "_NET_CLIENT_LIST_STACKING"], "xprop") else {
        return Vec::new();
    };
    let mut out = Vec::new();
    // bottom to top in the property: front first here
    for id in parse_stacking(&stack).into_iter().rev() {
        let pid = run(&["-id", &id, "_NET_WM_PID"], "xprop").and_then(|s| parse_pid(&s));
        let Some(info) = run(&["-id", &id], "xwininfo") else {
            continue;
        };
        if let Some(mut w) = parse_xwininfo(&info) {
            w.id = parse_x11_id(&id).unwrap_or(0);
            w.pid = pid.unwrap_or(0);
            out.push(w);
        }
    }
    out
}

/// Linux X11: the id of the window in front with the keyboard focus (`_NET_ACTIVE_WINDOW`), when the window manager
/// says.
#[cfg(target_os = "linux")]
pub fn active() -> Option<u64> {
    let o = std::process::Command::new("xprop")
        .args(["-root", "_NET_ACTIVE_WINDOW"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    if !o.status.success() {
        return None;
    }
    parse_active(&String::from_utf8_lossy(&o.stdout))
}

/// `_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2200007`.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn parse_active(s: &str) -> Option<u64> {
    parse_x11_id(s.split_once('#')?.1).filter(|&id| id != 0)
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn list_platform() -> Vec<WindowInfo> {
    Vec::new()
}

/// Window ids of `xprop -root _NET_CLIENT_LIST_STACKING`, bottom to top.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn parse_stacking(s: &str) -> Vec<String> {
    let Some((_, ids)) = s.split_once('#') else {
        return Vec::new();
    };
    ids.split(',')
        .map(|t| t.trim().to_string())
        .filter(|t| t.starts_with("0x"))
        .collect()
}

/// `0x2200007` (an X11 window id as `xprop` prints it).
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
pub(crate) fn parse_x11_id(s: &str) -> Option<u64> {
    u64::from_str_radix(s.trim().strip_prefix("0x")?, 16).ok()
}

/// `_NET_WM_PID(CARDINAL) = 1234`.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn parse_pid(s: &str) -> Option<u32> {
    s.split_once('=')?.1.trim().parse().ok()
}

/// A viewable window's rectangle and title from `xwininfo -id`.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
pub(crate) fn parse_xwininfo(s: &str) -> Option<WindowInfo> {
    let field = |name: &str| -> Option<f64> {
        s.lines()
            .find_map(|l| l.trim().strip_prefix(name))
            .and_then(|v| v.trim().parse().ok())
    };
    let viewable = s.lines().any(|l| l.trim() == "Map State: IsViewable");
    if !viewable {
        return None;
    }
    let title = s
        .lines()
        .find_map(|l| {
            let (_, rest) = l.split_once("xwininfo: Window id:")?;
            let start = rest.find('"')?;
            let end = rest.rfind('"')?;
            (end > start).then(|| rest[start + 1..end].to_string())
        })
        .unwrap_or_default();
    Some(WindowInfo {
        rect: Rect {
            x: field("Absolute upper-left X:")?,
            y: field("Absolute upper-left Y:")?,
            w: field("Width:")?,
            h: field("Height:")?,
        },
        app: String::new(),
        title,
        id: 0,
        pid: 0,
        blocked: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mac_listing_drops_invisible_windows() {
        let json = r#"[
          {"id": 77, "pid": 10, "app": "Safari", "title": "Start", "alpha": 1, "sharing": 1, "x": 0, "y": 25, "w": 800, "h": 600},
          {"pid": 99, "app": "SkitchCraft", "title": "", "alpha": 1, "sharing": 0, "x": 0, "y": 0, "w": 1440, "h": 900},
          {"pid": 11, "app": "Ghost", "title": "", "alpha": 0, "x": 5, "y": 5, "w": 100, "h": 100}
        ]"#;
        let w = parse_mac(json);
        assert_eq!(w.len(), 2);
        assert_eq!(w[0].app, "Safari");
        assert_eq!((w[1].app.as_str(), w[1].pid), ("SkitchCraft", 99));
        assert_eq!((w[0].id, w[0].pid), (77, 10));
        assert_eq!((w[0].blocked, w[1].blocked), (false, true));
        assert_eq!(
            w[0].rect,
            Rect {
                x: 0.0,
                y: 25.0,
                w: 800.0,
                h: 600.0
            }
        );
        assert!(parse_mac("not json").is_empty());
    }

    #[test]
    fn x11_listing_is_parsed() {
        let stack = "_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0x1a00003, 0x2200007\n";
        assert_eq!(parse_stacking(stack), vec!["0x1a00003", "0x2200007"]);
        assert!(parse_stacking("_NET_CLIENT_LIST_STACKING:  not found.").is_empty());
        assert_eq!(parse_pid("_NET_WM_PID(CARDINAL) = 4242\n"), Some(4242));
        assert_eq!(parse_x11_id("0x2200007"), Some(0x2200007));
        assert_eq!(parse_x11_id("42"), None);
        assert_eq!(
            parse_active("_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2200007\n"),
            Some(0x2200007)
        );
        assert_eq!(
            parse_active("_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0"),
            None
        );
        let info = "\nxwininfo: Window id: 0x2200007 \"Terminal — bash\"\n\n  Absolute upper-left X:  120\n  Absolute upper-left Y:  64\n  Relative upper-left X:  0\n  Width: 900\n  Height: 600\n  Map State: IsViewable\n";
        let w = parse_xwininfo(info).unwrap();
        assert_eq!(w.title, "Terminal — bash");
        assert_eq!(
            w.rect,
            Rect {
                x: 120.0,
                y: 64.0,
                w: 900.0,
                h: 600.0
            }
        );
        assert!(parse_xwininfo(&info.replace("IsViewable", "IsUnMapped")).is_none());
    }
}
