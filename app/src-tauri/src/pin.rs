//! Pin to screen: the flattened picture in a small window without a frame that stays above the other windows, so
//! it can be read while working in another app.
//!
//! Each pin is a window `pin-<N>` that shows a snapshot taken when it was pinned (later edits do not change it). The
//! snapshot is a PNG kept in memory and read by the window through the `sc` protocol (`/pin/<N>`), not a data URL;
//! a very large picture is reduced first ([`max_side`]). The window's own view (`app/src/pin`) moves, resizes and
//! fades it. Pins are helper windows ([`crate::record::is_helper`]): they are not workspaces for the Dock, the menu
//! icon, the session or the "last window closed" rules.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use sc_annotate::{Annotation, Rect};
use sc_engine::{DecodeOptions, ExportFormat};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::commands::{Padding, Shared, blocking, preview, render_pipeline, write_clipboard};
use crate::error::CmdError;
use crate::protocol::Reply;

/// Label prefix of the pin windows (`pin-<N>`).
const PREFIX: &str = "pin-";
/// Path prefix of a pin's picture in the `sc` protocol (`/pin/<N>`).
const ROUTE: &str = "/pin/";
/// Event a pin window gets for a menu bar command (`"save"`).
const COMMAND_EVENT: &str = "pin-command";

/// Longest side of a pinned picture, in pixels: no screen shows more.
const MAX_SIDE: u32 = 8192;
/// Most pixels of a pinned picture (an 8K screen has 33 million): bounds the memory a pin takes.
const MAX_PIXELS: f64 = 36_000_000.0;
/// Share of the screen's usable area a new pin may cover.
const FIT: f64 = 0.8;
/// A pin is never smaller than this (logical px): its long side, and its short side when the long one still fits.
const MIN_LONG: f64 = 64.0;
const MIN_SHORT: f64 = 16.0;
/// Each new pin opens this far (logical px) right and below the place of the one before.
const CASCADE: f64 = 28.0;
/// Pins after this many start again from the first place.
const CASCADE_STEPS: u64 = 8;

/// Marks the page as a pin before it loads, so it is see-through at once (see `pin.css`).
const PIN_SCRIPT: &str = "(function () {
  var mark = function () { var d = document.documentElement; if (!d) return false; d.classList.add('pin-window'); return true; };
  if (!mark()) new MutationObserver(function (_, o) { if (mark()) o.disconnect(); }).observe(document, { childList: true });
})();";

/// True for the label of a pin window.
pub fn is_pin(label: &str) -> bool {
    id_of(label).is_some()
}

/// The pin number in a window label (`pin-<N>`).
fn id_of(label: &str) -> Option<u64> {
    label.strip_prefix(PREFIX)?.parse().ok()
}

/// True for a `sc` protocol path that asks for a pin's picture.
pub fn is_pin_path(path: &str) -> bool {
    path.starts_with(ROUTE)
}

/// A pinned picture.
struct Pin {
    /// The picture as a PNG.
    png: Vec<u8>,
    /// File name offered by Save (`name.png`).
    name: String,
    /// The window's title, in the interface language: the view names its picture with it.
    title: String,
    width: u32,
    height: u32,
    see_through: bool,
}

/// The open pins, by number.
#[derive(Default)]
pub struct Pins {
    next: AtomicU64,
    map: Mutex<HashMap<u64, Arc<Pin>>>,
}

impl Pins {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<u64, Arc<Pin>>> {
        self.map.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn add(&self, pin: Pin) -> u64 {
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        self.lock().insert(id, Arc::new(pin));
        id
    }

    fn get(&self, label: &str) -> Option<Arc<Pin>> {
        self.lock().get(&id_of(label)?).cloned()
    }

    fn remove(&self, label: &str) {
        if let Some(id) = id_of(label) {
            self.lock().remove(&id);
        }
    }

    fn count(&self) -> u64 {
        self.lock().len() as u64
    }
}

/// A pin window was destroyed: its picture is dropped. Called for every window (see `windows::on_window_event`).
pub fn forget(app: &AppHandle, label: &str) {
    if let Some(pins) = app.try_state::<Pins>() {
        pins.remove(label);
    }
}

/// The windows on screen (`visible`, their labels) are all pins: no workspace is on screen behind them.
fn only_pins<'a>(visible: impl Iterator<Item = &'a str>) -> bool {
    let mut some = false;
    let mut all = true;
    for label in visible {
        some = true;
        all &= is_pin(label);
    }
    some && all
}

/// macOS, the Dock icon clicked: true when the only windows on screen are pins, so a workspace must come forward
/// (the system counts the pins as windows on screen and would do nothing).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn only_pins_visible(app: &AppHandle) -> bool {
    let windows = app.webview_windows();
    only_pins(
        windows
            .values()
            .filter(|w| w.is_visible().unwrap_or(false))
            .map(|w| w.label()),
    )
}

/// Answers `/pin/<N>` of the `sc` protocol: the picture of pin `N`, for its own window only (`asker` is the label of
/// the window that asks).
pub fn reply(app: &AppHandle, path: &str, asker: &str) -> Reply {
    let found = path
        .strip_prefix(ROUTE)
        .and_then(|n| n.parse::<u64>().ok())
        .filter(|id| id_of(asker) == Some(*id))
        .and_then(|_| app.try_state::<Pins>()?.get(asker));
    match found {
        Some(pin) => Reply {
            status: 200,
            content_type: "image/png",
            body: pin.png.clone(),
        },
        None => Reply {
            status: 404,
            content_type: "text/plain; charset=utf-8",
            body: b"no such pin".to_vec(),
        },
    }
}

/// The longest side a pinned picture of `width` x `height` pixels may keep: [`MAX_SIDE`], or less when the picture
/// would still have more than [`MAX_PIXELS`].
fn max_side(width: u32, height: u32) -> u32 {
    let (long, short) = (
        f64::from(width.max(height).max(1)),
        f64::from(width.min(height).max(1)),
    );
    let by_pixels = (MAX_PIXELS * long / short).sqrt().floor();
    by_pixels.min(f64::from(MAX_SIDE)).max(1.0) as u32
}

/// A rectangle on screen, in logical px.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Frame {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Where a new pin opens: the picture at its real size (`image` pixels on a screen of `scale`), made smaller to cover
/// at most [`FIT`] of the usable area `work`, and larger when it would be too small to grab; in the middle of `work`,
/// moved by [`CASCADE`] for each pin already open (`nth`), and always inside `work`. The sides keep the picture's ratio.
fn initial_frame(image: (u32, u32), scale: f64, work: Frame, nth: u64) -> Frame {
    let scale = if scale > 0.0 { scale } else { 1.0 };
    let (w0, h0) = (
        f64::from(image.0.max(1)) / scale,
        f64::from(image.1.max(1)) / scale,
    );
    let room = (work.w * FIT / w0).min(work.h * FIT / h0);
    let wanted = (MIN_LONG / w0.max(h0)).max(MIN_SHORT / w0.min(h0));
    // real size unless it does not fit; a tiny picture grows, as far as the screen allows
    let k = room.min(1.0).max(wanted.min(room));
    let (w, h) = ((w0 * k).round().max(1.0), (h0 * k).round().max(1.0));
    let step = CASCADE * (nth % CASCADE_STEPS) as f64;
    let place = |from: f64, room: f64, size: f64| {
        let last = (from + room - size).max(from);
        (from + (room - size) / 2.0 + step)
            .clamp(from, last)
            .round()
    };
    Frame {
        x: place(work.x, work.w, w),
        y: place(work.y, work.h, h),
        w,
        h,
    }
}

/// The usable area (logical px) and the scale of the screen `window` is on.
fn screen_of(window: &WebviewWindow) -> Option<(Frame, f64)> {
    let m = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let scale = m.scale_factor();
    let area = m.work_area();
    let pos = area.position.to_logical::<f64>(scale);
    let size = area.size.to_logical::<f64>(scale);
    Some((
        Frame {
            x: pos.x,
            y: pos.y,
            w: size.width,
            h: size.height,
        },
        scale,
    ))
}

/// The file name Save offers for a pin of the picture `name`: its base name, as a PNG.
fn save_name(name: &str) -> String {
    let base = std::path::Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with('.'))
        .unwrap_or("pinned");
    format!("{base}.png")
}

/// Whether a pin window can be see-through (its opacity can change): always on macOS and Windows; on Linux only
/// with a compositor and GL (see [`crate::windows::linux_see_through`]).
fn see_through() -> bool {
    #[cfg(target_os = "linux")]
    {
        crate::windows::linux_see_through()
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

/// Pins the flattened picture (annotations burnt in, as an export would write it) in a new window above the other
/// windows, on the screen of the calling window. `name` is the picture's file name, `title` the window's title
/// (already in the interface language).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn pin_to_screen(
    app: AppHandle,
    window: WebviewWindow,
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    pad: Option<Padding>,
    name: String,
    title: String,
) -> Result<(), CmdError> {
    let state = state.inner().clone();
    let transparent = see_through();
    let window_title = title.clone();
    let pin = blocking(move || {
        let rendered = render_pipeline(&state, doc_id, &annotations, crop.as_ref(), pad.as_ref())?;
        let full = rendered.raster;
        let max = max_side(full.width, full.height);
        let raster = if full.width.max(full.height) > max {
            preview(&full, max)
        } else {
            full
        };
        Ok(Pin {
            png: sc_engine::encode(&raster, ExportFormat::Png)?,
            name: save_name(&name),
            title,
            width: raster.width,
            height: raster.height,
            see_through: transparent,
        })
    })
    .await?;
    let pins = app.state::<Pins>();
    let (work, scale) = screen_of(&window).ok_or_else(|| CmdError::new("io", "no screen"))?;
    let frame = initial_frame((pin.width, pin.height), scale, work, pins.count());
    let id = pins.add(pin);
    let label = format!("{PREFIX}{id}");
    let built = WebviewWindowBuilder::new(&app, &label, WebviewUrl::default())
        .title(window_title)
        .decorations(false)
        .transparent(transparent)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // GTK gives a window that is not resizable the size it was built with, whatever is asked for after
        .resizable(cfg!(target_os = "linux"))
        .maximizable(false)
        .minimizable(false)
        // the first press on a pin that is not focused already drags it
        .accept_first_mouse(true)
        .initialization_script(PIN_SCRIPT)
        .inner_size(frame.w, frame.h)
        .position(frame.x, frame.y)
        .visible(false)
        .build();
    let w = match built {
        Ok(w) => w,
        Err(e) => {
            pins.remove(&label);
            return Err(CmdError::new("io", format!("could not open a window: {e}")));
        }
    };
    // macOS: over a full-screen app too; on this Space only until the user asks for all (`pin_every_desktop`)
    crate::record::set_all_spaces(&w, false);
    let _ = w.show();
    let _ = w.set_focus();
    Ok(())
}

/// What a pin window needs to show its picture.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinInfo {
    /// The pin number: its picture is at `/pin/<id>` of the `sc` protocol.
    id: u64,
    /// File name offered by Save.
    name: String,
    /// The window's title.
    title: String,
    /// Size of the picture, in pixels.
    width: u32,
    height: u32,
    /// The window is see-through: its opacity can change.
    see_through: bool,
}

fn pin_of(window: &WebviewWindow) -> Result<(u64, Arc<Pin>), CmdError> {
    let label = window.label();
    id_of(label)
        .zip(window.state::<Pins>().get(label))
        .ok_or_else(|| CmdError::invalid("not a pinned picture"))
}

/// The calling pin window's picture.
#[tauri::command]
pub fn pin_info(window: WebviewWindow) -> Result<PinInfo, CmdError> {
    let (id, pin) = pin_of(&window)?;
    Ok(PinInfo {
        id,
        name: pin.name.clone(),
        title: pin.title.clone(),
        width: pin.width,
        height: pin.height,
        see_through: pin.see_through,
    })
}

/// Copies the calling pin window's picture to the clipboard.
#[tauri::command]
pub async fn pin_copy(window: WebviewWindow) -> Result<(), CmdError> {
    let (_, pin) = pin_of(&window)?;
    blocking(move || {
        let (raster, _, _) = sc_engine::decode_bytes(&pin.png, &DecodeOptions::default())?;
        write_clipboard(raster)
    })
    .await
}

/// Writes the calling pin window's picture to `path` (a PNG; the path comes from the save dialog).
#[tauri::command]
pub async fn pin_save(window: WebviewWindow, path: String) -> Result<(), CmdError> {
    let (_, pin) = pin_of(&window)?;
    blocking(move || Ok(std::fs::write(&path, &pin.png)?)).await
}

/// Keeps the calling pin window at its place on every virtual desktop (macOS: Space), or on the current one only.
#[tauri::command]
pub fn pin_every_desktop(window: WebviewWindow, on: bool) -> Result<(), CmdError> {
    pin_of(&window)?;
    set_every_desktop(&window, on)
        .map_err(|e| CmdError::new("io", format!("could not change the desktops: {e}")))
}

#[cfg(target_os = "macos")]
fn set_every_desktop(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
    crate::record::set_all_spaces(window, on);
    Ok(())
}

/// Windows has no public call for this, and Tauri does nothing here. A tool window (`WS_EX_TOOLWINDOW`: no taskbar
/// button, no Alt+Tab entry) belongs to no virtual desktop, so the system shows it on all of them.
#[cfg(windows)]
fn set_every_desktop(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, GetWindowLongPtrW, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SWP_NOZORDER, SetWindowLongPtrW, SetWindowPos, WS_EX_TOOLWINDOW,
    };
    let hwnd = window.hwnd()?.0;
    // SAFETY: the handle is our own live window; the calls only read and set its style.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let tool = WS_EX_TOOLWINDOW as isize;
        SetWindowLongPtrW(
            hwnd,
            GWL_EXSTYLE,
            if on { style | tool } else { style & !tool },
        );
        SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
        );
    }
    Ok(())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn set_every_desktop(window: &WebviewWindow, on: bool) -> tauri::Result<()> {
    window.set_visible_on_all_workspaces(on)
}

/// What a menu bar command does while a pin has the keyboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MenuRoute {
    /// Closes the pin.
    Close,
    /// Saves the pin's picture.
    Save,
    /// Not about a picture (capture, help, a new window…): runs as usual.
    Pass,
    /// Would change the picture of a workspace window that is not in front: does nothing.
    Ignore,
}

/// Commands that do not act on the picture of the workspace window, so they still run while a pin is in front.
const PASS: &[&str] = &[
    "app.",
    "help.",
    "capture.",
    "record.",
    "recent.",
    "file.newWindow",
    "file.open",
    "file.newFromClipboard",
    "file.sharedLinks",
    "window.notifications",
];

fn menu_route(id: &str) -> MenuRoute {
    match id {
        "file.close" | "file.closeWindow" => MenuRoute::Close,
        "file.save" | "file.saveAs" | "file.export" => MenuRoute::Save,
        _ if PASS.iter().any(|p| id.starts_with(p)) => MenuRoute::Pass,
        _ => MenuRoute::Ignore,
    }
}

/// A menu bar command (macOS) while a pin has the keyboard: Close closes the pin and Save saves it, instead of the
/// picture of a workspace window behind. True when the command was handled here.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn menu_command(app: &AppHandle, id: &str) -> bool {
    let Some(w) = app
        .webview_windows()
        .into_values()
        .find(|w| is_pin(w.label()) && w.is_focused().unwrap_or(false))
    else {
        return false;
    };
    match menu_route(id) {
        MenuRoute::Close => {
            let _ = w.close();
        }
        MenuRoute::Save => {
            let _ = app.emit_to(w.label(), COMMAND_EVENT, "save");
        }
        MenuRoute::Pass => return false,
        MenuRoute::Ignore => {}
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Frame = Frame {
        x: 0.0,
        y: 25.0,
        w: 1440.0,
        h: 875.0,
    };

    fn pin(name: &str) -> Pin {
        Pin {
            png: vec![1, 2, 3],
            name: name.to_owned(),
            title: String::new(),
            width: 10,
            height: 10,
            see_through: true,
        }
    }

    #[test]
    fn pin_labels_are_helpers_and_not_workspaces() {
        assert!(is_pin("pin-1") && is_pin("pin-42"));
        assert!(!is_pin("pin-") && !is_pin("pin-x") && !is_pin("main") && !is_pin("w2"));
        assert!(!is_pin("rec-bar"));
        assert!(crate::record::is_helper("pin-3"));
        assert!(!crate::record::is_helper("main") && !crate::record::is_helper("w3"));
    }

    #[test]
    fn pins_are_numbered_and_forgotten_by_label() {
        let pins = Pins::default();
        let (a, b) = (pins.add(pin("a.png")), pins.add(pin("b.png")));
        assert_eq!((a, b, pins.count()), (1, 2, 2));
        assert_eq!(
            pins.get("pin-2").map(|p| p.name.clone()).as_deref(),
            Some("b.png")
        );
        assert!(pins.get("pin-3").is_none() && pins.get("main").is_none());
        pins.remove("pin-1");
        pins.remove("w2");
        assert_eq!(pins.count(), 1);
        assert!(pins.get("pin-1").is_none());
        // a number is not used again
        assert_eq!(pins.add(pin("c.png")), 3);
    }

    #[test]
    fn a_screenshot_opens_at_its_real_size_in_the_middle() {
        // 800 x 600 pixels of a Retina screen: 400 x 300 points
        let f = initial_frame((800, 600), 2.0, WORK, 0);
        assert_eq!((f.w, f.h), (400.0, 300.0));
        assert_eq!((f.x, f.y), (520.0, 313.0));
    }

    #[test]
    fn a_large_picture_is_fitted_keeping_its_ratio() {
        let f = initial_frame((6000, 3000), 1.0, WORK, 0);
        assert_eq!((f.w, f.h), (1152.0, 576.0));
        assert!(f.x >= WORK.x && f.x + f.w <= WORK.x + WORK.w);
        assert!(f.y >= WORK.y && f.y + f.h <= WORK.y + WORK.h);
        // a tall one is limited by the height
        let t = initial_frame((1000, 4000), 1.0, WORK, 0);
        assert_eq!((t.w, t.h), (175.0, 700.0));
    }

    #[test]
    fn a_tiny_picture_grows_enough_to_be_grabbed() {
        let f = initial_frame((16, 16), 1.0, WORK, 0);
        assert_eq!((f.w, f.h), (64.0, 64.0));
        // a thin line: its short side counts too, as far as the screen allows
        let line = initial_frame((400, 4), 1.0, WORK, 0);
        assert_eq!((line.w, line.h), (1152.0, 12.0));
    }

    #[test]
    fn pins_cascade_and_stay_on_the_screen() {
        let first = initial_frame((800, 600), 2.0, WORK, 0);
        let third = initial_frame((800, 600), 2.0, WORK, 2);
        assert_eq!((third.x - first.x, third.y - first.y), (56.0, 56.0));
        // the ninth starts again
        assert_eq!(initial_frame((800, 600), 2.0, WORK, 8), first);
        // a pin as large as allowed cannot move right: it stays inside
        for n in 0..8 {
            let f = initial_frame((6000, 3000), 1.0, WORK, n);
            assert!(
                f.x + f.w <= WORK.x + WORK.w && f.y + f.h <= WORK.y + WORK.h,
                "{n}"
            );
        }
        // a screen that is not the first one
        let other = Frame {
            x: -1920.0,
            y: 0.0,
            w: 1920.0,
            h: 1080.0,
        };
        let f = initial_frame((800, 600), 1.0, other, 0);
        assert_eq!((f.x, f.y), (-1360.0, 240.0));
        // a broken scale counts as 1
        assert_eq!(initial_frame((800, 600), 0.0, other, 0), f);
    }

    #[test]
    fn very_large_pictures_are_reduced() {
        // a 5K screenshot stays as it is
        assert!(max_side(5120, 2880) >= 5120);
        assert_eq!(max_side(8192, 2000), 8192);
        // a long strip is limited by its side, a large square by its pixels
        assert_eq!(max_side(30_000, 1000), 8192);
        assert_eq!(max_side(10_000, 10_000), 6000);
        assert_eq!(max_side(0, 0), 6000);
        let side = f64::from(max_side(12_000, 9000));
        assert!(side * side * 0.75 <= MAX_PIXELS);
    }

    #[test]
    fn save_offers_a_png_named_after_the_picture() {
        assert_eq!(save_name("shot.jpg"), "shot.png");
        assert_eq!(save_name("/tmp/a b.webp"), "a b.png");
        assert_eq!(save_name("archive.tar.gz"), "archive.tar.png");
        assert_eq!(save_name(""), "pinned.png");
        assert_eq!(save_name(".hidden"), "pinned.png");
    }

    #[test]
    fn menu_commands_never_reach_a_hidden_picture() {
        assert_eq!(menu_route("file.close"), MenuRoute::Close);
        assert_eq!(menu_route("file.closeWindow"), MenuRoute::Close);
        for id in ["file.save", "file.saveAs", "file.export"] {
            assert_eq!(menu_route(id), MenuRoute::Save, "{id}");
        }
        for id in [
            "capture.region",
            "record.screen",
            "help.shortcuts",
            "app.about",
            "file.open",
            "file.openFolder",
            "file.newWindow",
            "recent./tmp/a.png",
        ] {
            assert_eq!(menu_route(id), MenuRoute::Pass, "{id}");
        }
        for id in [
            "edit.undo",
            "edit.clear",
            "image.rotateLeft",
            "file.saveDocument",
            "file.shareLink",
            "file.pin",
            "arrange.delete",
            "view.zoomIn",
            "share.@desktop",
        ] {
            assert_eq!(menu_route(id), MenuRoute::Ignore, "{id}");
        }
    }

    #[test]
    fn the_dock_brings_a_workspace_back_when_only_pins_are_on_screen() {
        assert!(only_pins(["pin-1", "pin-2"].into_iter()));
        assert!(!only_pins(["pin-1", "main"].into_iter()));
        // a recording is running: its bar is on screen, the Dock does what it did
        assert!(!only_pins(["pin-1", "rec-bar"].into_iter()));
        assert!(!only_pins(std::iter::empty()));
    }

    #[test]
    fn protocol_paths() {
        assert!(is_pin_path("/pin/3"));
        assert!(!is_pin_path("/tile/1/0/0/0") && !is_pin_path("/thumb/1/2"));
    }
}
