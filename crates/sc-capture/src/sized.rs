//! "Capture sized window": makes a window as big as asked, captures it and gives the window its size back,
//! so the image is exactly the asked size in pixels.
//!
//! 1. A first capture of the window as it is gives the pixels per window unit (2 on a Retina display, where
//!    windows are measured in points; 1 elsewhere).
//! 2. The window is resized to the asked size in its units (rounded up), then the app gets time to lay out and
//!    paint.
//! 3. A second capture. A pixel too many (the rounding to whole points) is cut on the right and the bottom.
//! 4. The window gets its size back, when asked.
//!
//! A window in full screen cannot take another size: it leaves full screen before step 1 and, when its size is given
//! back, goes back to full screen after step 4.
//!
//! - macOS: the Accessibility API resizes the window and takes it out of full screen (this app needs Accessibility
//!   access); `screencapture -l` captures it without its shadow, even when other windows cover it. The window is
//!   looked up wherever it is: an app in full screen has a Space of its own.
//! - Windows: `SetWindowPos`, with the invisible resize borders added; GDI captures the visible frame on screen, so
//!   the window must be in front ([`bring_to_front`]) and this app's window out of the way.
//! - Linux X11: `wmctrl` or `xdotool` resizes and takes the window out of full screen, `import` or `maim` captures the window, without the frame that the
//!   window manager draws around it. Wayland lets no app resize another app's window: not available.
//!
//! "Record sized window" uses the same steps without the captures ([`resize`]): the window leaves full screen, takes
//! the size, moves onto its screen when it sticks out, and gets all of that back when the recording ends
//! ([`Resized::restore`]).
//!
//! An app can refuse a size (a minimum, maximum or fixed size, a terminal that sizes by whole characters): the
//! capture then keeps the size the app chose and says it is not exact.

use std::time::{Duration, Instant};

use image::RgbaImage;

use crate::CaptureError;
use crate::record::Rect;
use crate::window_list::WindowInfo;

/// The largest width or height that can be asked for, in pixels.
pub const MAX_SIDE: u32 = 16_384;
/// How long a resize may take to show in the window's frame.
const SETTLE: Duration = Duration::from_millis(1500);
const POLL: Duration = Duration::from_millis(100);
/// Time for the app to lay out and paint at its new size.
const PAINT: Duration = Duration::from_millis(350);
/// How long leaving full screen may take (macOS animates it).
const LEAVE_FULL_SCREEN: Duration = Duration::from_secs(4);

/// A capture made at an asked size.
#[derive(Debug)]
pub struct SizedShot {
    pub image: RgbaImage,
    /// True when the image has the asked size; false when the app kept another size (the image is then the whole
    /// window, as the app sized it).
    pub exact: bool,
}

/// True when this machine can resize and capture another app's window.
pub fn available() -> bool {
    #[cfg(any(target_os = "macos", windows))]
    {
        true
    }
    #[cfg(target_os = "linux")]
    {
        use crate::record::which_tool;
        crate::window_list::available()
            && (which_tool("wmctrl").is_some() || which_tool("xdotool").is_some())
            && (which_tool("import").is_some() || which_tool("maim").is_some())
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        false
    }
}

/// Puts the window in front of the others (best effort). Call it while this app is in front: Windows only lets the
/// app in front give the focus away.
pub fn bring_to_front(win: &WindowInfo) {
    #[cfg(windows)]
    win32::bring_to_front(win.id);
    #[cfg(target_os = "linux")]
    x11::bring_to_front(win.id);
    // macOS captures the window itself, even behind others
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = win;
}

/// Puts the window and its app in front, so a recording of its rectangle shows it (macOS: the Accessibility API;
/// elsewhere [`bring_to_front`]).
pub fn raise(win: &WindowInfo) {
    #[cfg(target_os = "macos")]
    mac::raise(win);
    #[cfg(not(target_os = "macos"))]
    bring_to_front(win);
}

/// True when this app may resize other apps' windows now (macOS: Accessibility access; elsewhere always).
pub fn allowed() -> bool {
    #[cfg(target_os = "macos")]
    {
        mac::trusted()
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

/// Leaves out of `list` the windows the system cannot resize (macOS: the ones the Accessibility API does not show,
/// as the title bar of an app in full screen, which is a window of its own). This process's windows, and all of them
/// when that is not known (no Accessibility access yet), are kept.
pub fn retain_resizable(list: &mut Vec<WindowInfo>) {
    #[cfg(target_os = "macos")]
    if mac::trusted() {
        let me = std::process::id();
        let mut known: std::collections::HashMap<u32, Option<Vec<u64>>> = Default::default();
        list.retain(|w| {
            w.pid == me
                || known
                    .entry(w.pid)
                    .or_insert_with(|| mac::window_ids(w.pid))
                    .as_ref()
                    .is_none_or(|ids| ids.contains(&w.id))
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = list;
}

/// macOS: asks for Accessibility access (the system lists the app in Privacy & Security ▸ Accessibility) and opens
/// that page. Elsewhere nothing is needed.
pub fn request_access() -> Result<(), CaptureError> {
    #[cfg(target_os = "macos")]
    {
        mac::ask_access();
        std::process::Command::new("/usr/bin/open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            .status()
            .map_err(|e| CaptureError::Failed(format!("cannot open System Settings: {e}")))?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(())
    }
}

/// How the window is resized and taken out of (and back into) full screen: the system's way ([`System`]) or the
/// app's own, for its own windows.
pub trait Resizer {
    /// Makes the window `w` x `h` in its units (the units of [`WindowInfo::rect`]).
    fn set_size(&self, win: &WindowInfo, w: f64, h: f64) -> Result<(), CaptureError>;
    /// True when the window is in full screen (false when that is not known).
    fn full_screen(&self, _win: &WindowInfo) -> bool {
        false
    }
    /// Puts the window into full screen or takes it out.
    fn set_full_screen(&self, _win: &WindowInfo, _on: bool) -> Result<(), CaptureError> {
        Ok(())
    }
    /// Moves the window's top left corner to `x`, `y` in its units.
    fn set_position(&self, _win: &WindowInfo, _x: f64, _y: f64) -> Result<(), CaptureError> {
        Err(CaptureError::Unavailable(
            "windows cannot be moved here".into(),
        ))
    }
}

/// The system's way to resize another app's window (macOS: the Accessibility API; Windows: `SetWindowPos`; Linux:
/// `wmctrl` or `xdotool`).
pub struct System;

impl Resizer for System {
    fn set_size(&self, win: &WindowInfo, w: f64, h: f64) -> Result<(), CaptureError> {
        platform::set_size(win, w, h)
    }
    fn full_screen(&self, win: &WindowInfo) -> bool {
        platform::full_screen(win)
    }
    fn set_full_screen(&self, win: &WindowInfo, on: bool) -> Result<(), CaptureError> {
        platform::set_full_screen(win, on)
    }
    fn set_position(&self, win: &WindowInfo, x: f64, y: f64) -> Result<(), CaptureError> {
        platform::set_position(win, x, y)
    }
}

/// Captures `win` at `width` x `height` pixels (see the module's steps). `restore`: give the window its size back.
pub fn capture(
    win: &WindowInfo,
    width: u32,
    height: u32,
    restore: bool,
) -> Result<SizedShot, CaptureError> {
    capture_with(win, width, height, restore, &System)
}

/// [`capture`], with `resizer` in place of the system's way: this app resizes its own windows itself.
///
/// A window in full screen cannot take another size: it leaves full screen first, and goes back to it after when
/// `restore` asks for it.
pub fn capture_with(
    win: &WindowInfo,
    width: u32,
    height: u32,
    restore: bool,
    resizer: &dyn Resizer,
) -> Result<SizedShot, CaptureError> {
    if !(1..=MAX_SIDE).contains(&width) || !(1..=MAX_SIDE).contains(&height) {
        return Err(CaptureError::Failed(format!(
            "the size must be between 1 and {MAX_SIDE} pixels"
        )));
    }
    #[cfg(target_os = "macos")]
    if crate::macos::permission() != crate::Permission::Granted {
        return Err(CaptureError::PermissionDenied);
    }
    if !available() {
        return Err(CaptureError::Unavailable(
            "windows cannot be resized here".into(),
        ));
    }
    let now = current(win).ok_or_else(closed)?;
    let full = resizer.full_screen(&now);
    let shot = if full {
        resizer.set_full_screen(&now, false)?;
        left_full_screen(&now).and_then(|left| resized_shot(&left, width, height, restore, resizer))
    } else {
        resized_shot(&now, width, height, restore, resizer)
    };
    if full && restore {
        let _ = resizer.set_full_screen(&now, true);
    }
    shot
}

/// A window made a size for a recording by [`resize`].
#[derive(Debug, Clone)]
pub struct Resized {
    /// The window as it is now: its rectangle is the one to record.
    pub window: WindowInfo,
    /// False when the app kept another size than the one asked for (the window then has the size the app chose).
    pub exact: bool,
    /// The window before (out of full screen).
    before: WindowInfo,
    /// It was in full screen.
    full: bool,
}

impl Resized {
    /// Gives the window its place and size back, and its full screen (best effort).
    pub fn restore(&self, resizer: &dyn Resizer) {
        let Some(now) = current(&self.window) else {
            return;
        };
        let b = &self.before.rect;
        // the place first, then the size (macOS keeps a window from growing past its screen's edge), then the place
        // again (a window that shrinks may move)
        if !same_size((now.rect.x, now.rect.y), (b.x, b.y)) {
            let _ = resizer.set_position(&now, b.x, b.y);
        }
        if !same_size((now.rect.w, now.rect.h), (b.w, b.h)) {
            let _ = resizer.set_size(&now, b.w, b.h);
            if let Ok(sized) = settle(&now, (b.w, b.h))
                && !same_size((sized.rect.x, sized.rect.y), (b.x, b.y))
            {
                let _ = resizer.set_position(&sized, b.x, b.y);
            }
        }
        if self.full {
            let _ = settle(&now, (b.w, b.h));
            let _ = resizer.set_full_screen(&now, true);
        }
    }
}

/// Makes `win` `width` x `height` pixels, at `scale` pixels per window unit, for a recording: it leaves full screen,
/// takes the size, and moves inside `bounds` (its screen's work area, in its units) when it sticks out. Fails when the
/// size does not fit in `bounds`. [`Resized::restore`] undoes it all.
pub fn resize(
    win: &WindowInfo,
    width: u32,
    height: u32,
    scale: f64,
    bounds: Rect,
    resizer: &dyn Resizer,
) -> Result<Resized, CaptureError> {
    if !(1..=MAX_SIDE).contains(&width) || !(1..=MAX_SIDE).contains(&height) {
        return Err(CaptureError::Failed(format!(
            "the size must be between 1 and {MAX_SIDE} pixels"
        )));
    }
    if !available() {
        return Err(CaptureError::Unavailable(
            "windows cannot be resized here".into(),
        ));
    }
    let target = units_for(width, height, scale);
    if target.0 > bounds.w + 0.5 || target.1 > bounds.h + 0.5 {
        let room = |u: f64| (u * scale).floor() as u32;
        return Err(CaptureError::Failed(format!(
            "{width} × {height} does not fit on the window's screen: at most {} × {} pixels",
            room(bounds.w),
            room(bounds.h)
        )));
    }
    let now = current(win).ok_or_else(closed)?;
    let full = resizer.full_screen(&now);
    if full {
        resizer.set_full_screen(&now, false)?;
    }
    let before = if full {
        left_full_screen(&now)
    } else {
        Ok(now)
    };
    let before = match before {
        Ok(b) => b,
        Err(e) => {
            let _ = resizer.set_full_screen(win, true);
            return Err(e);
        }
    };
    let done = Resized {
        window: before.clone(),
        exact: true,
        before,
        full,
    };
    match size_and_place(&done.before, target, &bounds, resizer) {
        Ok((window, exact)) => Ok(Resized {
            window,
            exact,
            ..done
        }),
        Err(e) => {
            done.restore(resizer);
            Err(e)
        }
    }
}

/// [`resize`] once out of full screen: the place, the size, and the place again (the app may have moved it). The
/// window is moved first where the new size fits: macOS keeps a window from growing past its screen's edge. The
/// window as it is then, and whether it took the size.
fn size_and_place(
    win: &WindowInfo,
    target: (f64, f64),
    bounds: &Rect,
    resizer: &dyn Resizer,
) -> Result<(WindowInfo, bool), CaptureError> {
    let mut now = win.clone();
    let sized = Rect {
        w: target.0,
        h: target.1,
        ..now.rect
    };
    if let Some(to) = inside(&sized, bounds) {
        resizer.set_position(&now, to.0, to.1)?;
        now = settle_at(&now, to)?;
    }
    if !same_size((now.rect.w, now.rect.h), target) {
        resizer.set_size(&now, target.0, target.1)?;
        now = settle(&now, target)?;
    }
    let exact = same_size((now.rect.w, now.rect.h), target);
    if let Some(to) = inside(&now.rect, bounds) {
        resizer.set_position(&now, to.0, to.1)?;
        now = settle_at(&now, to)?;
    }
    if inside(&now.rect, bounds).is_some() {
        return Err(CaptureError::Failed(
            "the window cannot be placed on its screen at this size".into(),
        ));
    }
    Ok((now, exact))
}

/// Where `r` goes to be inside `bounds` (as far inside as it can); `None` when it is inside already.
pub(crate) fn inside(r: &Rect, bounds: &Rect) -> Option<(f64, f64)> {
    let clamp = |v: f64, lo: f64, len: f64, room: f64| v.min(lo + room - len).max(lo);
    let x = clamp(r.x, bounds.x, r.w, bounds.w);
    let y = clamp(r.y, bounds.y, r.h, bounds.h);
    (!same_size((x, y), (r.x, r.y))).then_some((x, y))
}

/// Waits until the window's top left corner is at `to` (or the time is up), then lets it paint.
fn settle_at(win: &WindowInfo, to: (f64, f64)) -> Result<WindowInfo, CaptureError> {
    let start = Instant::now();
    let mut last = current(win).ok_or_else(closed)?;
    while !same_size((last.rect.x, last.rect.y), to) && start.elapsed() < SETTLE {
        std::thread::sleep(POLL);
        last = current(win).ok_or_else(closed)?;
    }
    std::thread::sleep(PAINT);
    current(win).ok_or_else(closed)
}

/// Steps 1 to 4 on a window that is not in full screen.
fn resized_shot(
    now: &WindowInfo,
    width: u32,
    height: u32,
    restore: bool,
    resizer: &dyn Resizer,
) -> Result<SizedShot, CaptureError> {
    let first = platform::grab(now)?;
    let scale = scale_of(first.dimensions(), (now.rect.w, now.rect.h));
    let target = units_for(width, height, scale);
    let slack = slack(scale);
    if same_size((now.rect.w, now.rect.h), target) {
        return Ok(fit(first, width, height, slack));
    }
    resizer.set_size(now, target.0, target.1)?;
    let shot = settle(now, target).and_then(|resized| platform::grab(&resized));
    if restore && let Some(back) = current(now) {
        let _ = resizer.set_size(&back, now.rect.w, now.rect.h);
    }
    Ok(fit(shot?, width, height, slack))
}

/// Waits until the window has left full screen (its size changed, then stayed the same), then lets it paint.
///
/// macOS takes the window out of the window list while it animates out of full screen (about half a second): a
/// window that is not seen is waited for, not taken as closed.
fn left_full_screen(win: &WindowInfo) -> Result<WindowInfo, CaptureError> {
    let full = (win.rect.w, win.rect.h);
    let start = Instant::now();
    let mut last: Option<(f64, f64)> = None;
    loop {
        std::thread::sleep(POLL);
        let size = current(win).map(|w| (w.rect.w, w.rect.h));
        if let (Some(size), Some(before)) = (size, last)
            && !same_size(size, full)
            && same_size(size, before)
        {
            break;
        }
        last = size;
        if start.elapsed() >= LEAVE_FULL_SCREEN {
            return Err(CaptureError::Failed(
                "the window did not leave full screen".into(),
            ));
        }
    }
    std::thread::sleep(PAINT);
    current(win).ok_or_else(closed)
}

fn closed() -> CaptureError {
    CaptureError::Failed("the window is no longer on screen".into())
}

/// `win` with its rectangle as it is now; `None` when it is gone.
fn current(win: &WindowInfo) -> Option<WindowInfo> {
    let rect = platform::rect(win)?;
    Some(WindowInfo {
        rect,
        ..win.clone()
    })
}

/// Waits until the window has the `target` size (or the time is up: the app may refuse it), then lets it paint.
fn settle(win: &WindowInfo, target: (f64, f64)) -> Result<WindowInfo, CaptureError> {
    let start = Instant::now();
    let mut last = current(win).ok_or_else(closed)?;
    while !same_size((last.rect.w, last.rect.h), target) && start.elapsed() < SETTLE {
        std::thread::sleep(POLL);
        last = current(win).ok_or_else(closed)?;
    }
    std::thread::sleep(PAINT);
    current(win).ok_or_else(closed)
}

fn same_size(a: (f64, f64), b: (f64, f64)) -> bool {
    (a.0 - b.0).abs() < 0.5 && (a.1 - b.1).abs() < 0.5
}

/// Pixels per window unit, from a capture of `image` pixels of a window of `units`. Values close to a quarter step
/// (1, 1.25, 1.5, 2…) are taken as that step.
pub(crate) fn scale_of(image: (u32, u32), units: (f64, f64)) -> f64 {
    if units.0 < 1.0 || image.0 == 0 {
        return 1.0;
    }
    let s = f64::from(image.0) / units.0;
    let step = (s * 4.0).round() / 4.0;
    let s = if (s - step).abs() < 0.02 { step } else { s };
    s.clamp(0.25, 8.0)
}

/// The window size, in its units, whose capture is at least `width` x `height` pixels.
pub(crate) fn units_for(width: u32, height: u32, scale: f64) -> (f64, f64) {
    let up = |px: u32| (f64::from(px) / scale - 1e-6).ceil().max(1.0);
    (up(width), up(height))
}

/// Pixels that rounding to whole window units can add on each side.
pub(crate) fn slack(scale: f64) -> u32 {
    (scale.ceil() as u32).max(1)
}

/// The capture at `width` x `height`: cut on the right and the bottom when it is at most `slack` pixels bigger;
/// else kept whole (the app chose another size) and not exact.
pub(crate) fn fit(image: RgbaImage, width: u32, height: u32, slack: u32) -> SizedShot {
    let (iw, ih) = image.dimensions();
    let close = iw >= width && ih >= height && iw - width <= slack && ih - height <= slack;
    if !close {
        return SizedShot {
            image,
            exact: false,
        };
    }
    let image = if (iw, ih) == (width, height) {
        image
    } else {
        image::imageops::crop_imm(&image, 0, 0, width, height).to_image()
    };
    SizedShot { image, exact: true }
}

#[cfg(target_os = "macos")]
use mac as platform;
#[cfg(target_os = "macos")]
pub(crate) fn grab_window(id: u64) -> Result<RgbaImage, CaptureError> {
    mac::grab_window(id)
}
#[cfg(windows)]
use win32 as platform;
#[cfg(target_os = "linux")]
use x11 as platform;

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod platform {
    use super::*;

    pub(super) fn rect(_: &WindowInfo) -> Option<Rect> {
        None
    }
    pub(super) fn grab(_: &WindowInfo) -> Result<RgbaImage, CaptureError> {
        Err(CaptureError::Unavailable("not available here".into()))
    }
    pub(super) fn set_size(_: &WindowInfo, _: f64, _: f64) -> Result<(), CaptureError> {
        Err(CaptureError::Unavailable("not available here".into()))
    }
    pub(super) fn full_screen(_: &WindowInfo) -> bool {
        false
    }
    pub(super) fn set_full_screen(_: &WindowInfo, _: bool) -> Result<(), CaptureError> {
        Ok(())
    }
    pub(super) fn set_position(_: &WindowInfo, _: f64, _: f64) -> Result<(), CaptureError> {
        Err(CaptureError::Unavailable("not available here".into()))
    }
}

#[cfg(target_os = "macos")]
mod mac {
    //! Accessibility API through plain C calls (ApplicationServices, CoreFoundation).
    use std::ffi::{CStr, c_char, c_void};
    use std::process::{Command, Stdio};

    use super::*;

    type CFTypeRef = *const c_void;

    #[repr(C)]
    #[derive(Debug, Clone, Copy, Default)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Debug, Clone, Copy, Default)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    /// The type of CoreFoundation's callback tables (only their address is used).
    #[repr(C)]
    struct Opaque([u8; 0]);

    const UTF8: u32 = 0x0800_0100;
    const AX_VALUE_CGPOINT: u32 = 1;
    const AX_VALUE_CGSIZE: u32 = 2;
    /// `kAXErrorAPIDisabled`: the app has no Accessibility access.
    const AX_API_DISABLED: i32 = -25211;
    /// `dlsym`'s `RTLD_DEFAULT` on macOS.
    const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;

    #[link(name = "ApplicationServices", kind = "framework")]
    unsafe extern "C" {
        fn AXIsProcessTrusted() -> bool;
        fn AXIsProcessTrustedWithOptions(options: CFTypeRef) -> bool;
        fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
        fn AXUIElementSetMessagingTimeout(el: CFTypeRef, seconds: f32) -> i32;
        fn AXUIElementCopyAttributeValue(
            el: CFTypeRef,
            attr: CFTypeRef,
            out: *mut CFTypeRef,
        ) -> i32;
        fn AXUIElementSetAttributeValue(el: CFTypeRef, attr: CFTypeRef, value: CFTypeRef) -> i32;
        fn AXUIElementPerformAction(el: CFTypeRef, action: CFTypeRef) -> i32;
        fn AXValueCreate(kind: u32, value: *const c_void) -> CFTypeRef;
        fn AXValueGetValue(value: CFTypeRef, kind: u32, out: *mut c_void) -> bool;
        static kAXTrustedCheckOptionPrompt: CFTypeRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFStringCreateWithCString(alloc: CFTypeRef, s: *const c_char, enc: u32) -> CFTypeRef;
        fn CFArrayGetCount(array: CFTypeRef) -> isize;
        fn CFArrayGetValueAtIndex(array: CFTypeRef, i: isize) -> CFTypeRef;
        fn CFDictionaryCreate(
            alloc: CFTypeRef,
            keys: *const CFTypeRef,
            values: *const CFTypeRef,
            count: isize,
            key_callbacks: *const Opaque,
            value_callbacks: *const Opaque,
        ) -> CFTypeRef;
        fn CFRetain(p: CFTypeRef) -> CFTypeRef;
        fn CFRelease(p: CFTypeRef);
        fn CFGetTypeID(p: CFTypeRef) -> usize;
        fn CFBooleanGetTypeID() -> usize;
        fn CFBooleanGetValue(b: CFTypeRef) -> u8;
        static kCFBooleanTrue: CFTypeRef;
        static kCFBooleanFalse: CFTypeRef;
        static kCFTypeDictionaryKeyCallBacks: Opaque;
        static kCFTypeDictionaryValueCallBacks: Opaque;
    }

    unsafe extern "C" {
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }

    /// `_AXUIElementGetWindow`: the window id of a window element. Private, so looked up when running (absent: the
    /// window is matched by its frame).
    type GetWindow = unsafe extern "C" fn(el: CFTypeRef, id: *mut u32) -> i32;

    fn get_window() -> Option<GetWindow> {
        // SAFETY: dlsym with a NUL-terminated name; a found symbol has this C signature (used by many window
        // managers since macOS 10.x).
        unsafe {
            let p = dlsym(RTLD_DEFAULT, c"_AXUIElementGetWindow".as_ptr());
            (!p.is_null()).then(|| std::mem::transmute::<*mut c_void, GetWindow>(p))
        }
    }

    /// A CoreFoundation object this code owns (released when dropped).
    struct Owned(CFTypeRef);

    impl Drop for Owned {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: an object from a Create / Copy call (or retained), released once.
                unsafe { CFRelease(self.0) };
            }
        }
    }

    fn cfstr(s: &CStr) -> Owned {
        // SAFETY: a NUL-terminated UTF-8 string.
        Owned(unsafe { CFStringCreateWithCString(std::ptr::null(), s.as_ptr(), UTF8) })
    }

    pub(super) fn trusted() -> bool {
        // SAFETY: no arguments.
        unsafe { AXIsProcessTrusted() }
    }

    /// Shows the system's Accessibility prompt (once per app) and lists the app in the settings.
    pub(super) fn ask_access() {
        // SAFETY: a one-entry dictionary of CoreFoundation constants with the standard callbacks, released after.
        unsafe {
            let keys = [kAXTrustedCheckOptionPrompt];
            let values = [kCFBooleanTrue];
            let options = Owned(CFDictionaryCreate(
                std::ptr::null(),
                keys.as_ptr(),
                values.as_ptr(),
                1,
                &raw const kCFTypeDictionaryKeyCallBacks,
                &raw const kCFTypeDictionaryValueCallBacks,
            ));
            AXIsProcessTrustedWithOptions(options.0);
        }
    }

    fn copy_attr(el: CFTypeRef, name: &CStr) -> Result<Owned, i32> {
        let attr = cfstr(name);
        let mut out: CFTypeRef = std::ptr::null();
        // SAFETY: `el` is a live AX element, `attr` a CFString, `out` a valid out pointer.
        let err = unsafe { AXUIElementCopyAttributeValue(el, attr.0, &mut out) };
        if err != 0 || out.is_null() {
            return Err(err);
        }
        Ok(Owned(out))
    }

    fn frame(el: CFTypeRef) -> Option<(CGPoint, CGSize)> {
        let pos = copy_attr(el, c"AXPosition").ok()?;
        let size = copy_attr(el, c"AXSize").ok()?;
        let (mut p, mut s) = (CGPoint::default(), CGSize::default());
        // SAFETY: AXValues of these types, read into structs of the matching layout.
        let ok = unsafe {
            AXValueGetValue(pos.0, AX_VALUE_CGPOINT, (&raw mut p).cast())
                && AXValueGetValue(size.0, AX_VALUE_CGSIZE, (&raw mut s).cast())
        };
        ok.then_some((p, s))
    }

    fn denied() -> CaptureError {
        CaptureError::ResizeDenied
    }

    /// The window's AX element: the one with its window id, else the one whose frame is its rectangle.
    fn find(win: &WindowInfo) -> Result<Owned, CaptureError> {
        if win.pid == 0 {
            return Err(closed());
        }
        let windows = app_windows(win.pid)?;
        let by_id = get_window();
        let mut best: Option<(f64, CFTypeRef)> = None;
        // SAFETY: `windows` is a CFArray of AX elements, alive while it is borrowed here.
        let count = unsafe { CFArrayGetCount(windows.0) };
        for i in 0..count {
            // SAFETY: `i` is in range; the element is owned by the array.
            let el = unsafe { CFArrayGetValueAtIndex(windows.0, i) };
            if let Some(f) = by_id {
                let mut id = 0u32;
                // SAFETY: `el` is an AX element, `id` a valid out pointer.
                if unsafe { f(el, &mut id) } == 0 && u64::from(id) == win.id {
                    // SAFETY: kept past the array's life, released by `Owned`.
                    return Ok(Owned(unsafe { CFRetain(el) }));
                }
            }
            if let Some((p, s)) = frame(el) {
                let r = &win.rect;
                let d = (p.x - r.x).abs()
                    + (p.y - r.y).abs()
                    + (s.width - r.w).abs()
                    + (s.height - r.h).abs();
                if best.is_none_or(|(bd, _)| d < bd) {
                    best = Some((d, el));
                }
            }
        }
        match best {
            // SAFETY: as above.
            Some((d, el)) if d <= 4.0 => Ok(Owned(unsafe { CFRetain(el) })),
            _ if rect(win).is_some() => Err(CaptureError::Failed(
                "this window cannot be resized: the app does not show it to the Accessibility API"
                    .into(),
            )),
            _ => Err(closed()),
        }
    }

    /// The AX elements of the app `pid`'s windows (a CFArray).
    fn app_windows(pid: u32) -> Result<Owned, CaptureError> {
        // SAFETY: creates an element for a process id (any value is accepted).
        let app = Owned(unsafe { AXUIElementCreateApplication(pid as i32) });
        // an app that hangs answers nothing: wait 1 s for it, not 6
        // SAFETY: a live element.
        unsafe { AXUIElementSetMessagingTimeout(app.0, 1.0) };
        match copy_attr(app.0, c"AXWindows") {
            Ok(w) => Ok(w),
            Err(AX_API_DISABLED) => Err(denied()),
            Err(_) => Err(CaptureError::Failed(
                "the app does not show its windows to the Accessibility API".into(),
            )),
        }
    }

    /// The ids of the app `pid`'s windows that the Accessibility API shows (so they can be resized); `None` when
    /// the ids cannot be read.
    pub(super) fn window_ids(pid: u32) -> Option<Vec<u64>> {
        let by_id = get_window()?;
        let Ok(windows) = app_windows(pid) else {
            return Some(Vec::new());
        };
        // SAFETY: as in `find`.
        let count = unsafe { CFArrayGetCount(windows.0) };
        let ids = (0..count)
            .filter_map(|i| {
                // SAFETY: as in `find`.
                let el = unsafe { CFArrayGetValueAtIndex(windows.0, i) };
                let mut id = 0u32;
                // SAFETY: as in `find`.
                (unsafe { by_id(el, &mut id) } == 0).then_some(u64::from(id))
            })
            .collect();
        Some(ids)
    }

    pub(super) fn set_size(win: &WindowInfo, w: f64, h: f64) -> Result<(), CaptureError> {
        if !trusted() {
            return Err(denied());
        }
        let el = find(win)?;
        let size = CGSize {
            width: w,
            height: h,
        };
        // SAFETY: a CGSize read by AXValueCreate during the call.
        let value = Owned(unsafe { AXValueCreate(AX_VALUE_CGSIZE, (&raw const size).cast()) });
        let attr = cfstr(c"AXSize");
        // SAFETY: live element, attribute name and value.
        match unsafe { AXUIElementSetAttributeValue(el.0, attr.0, value.0) } {
            0 => Ok(()),
            AX_API_DISABLED => Err(denied()),
            e => Err(CaptureError::Failed(format!(
                "the app did not let its window be resized (Accessibility error {e})"
            ))),
        }
    }

    /// True when the window is in full screen (`AXFullScreen`).
    pub(super) fn full_screen(win: &WindowInfo) -> bool {
        if !trusted() {
            return false;
        }
        let Ok(el) = find(win) else {
            return false;
        };
        let Ok(value) = copy_attr(el.0, c"AXFullScreen") else {
            return false;
        };
        // SAFETY: a live CoreFoundation object; its value is read only when it is a CFBoolean.
        unsafe { CFGetTypeID(value.0) == CFBooleanGetTypeID() && CFBooleanGetValue(value.0) != 0 }
    }

    pub(super) fn set_full_screen(win: &WindowInfo, on: bool) -> Result<(), CaptureError> {
        if !trusted() {
            return Err(denied());
        }
        let el = find(win)?;
        let attr = cfstr(c"AXFullScreen");
        // SAFETY: CoreFoundation constants.
        let value = unsafe { if on { kCFBooleanTrue } else { kCFBooleanFalse } };
        // SAFETY: live element, attribute name and value.
        match unsafe { AXUIElementSetAttributeValue(el.0, attr.0, value) } {
            0 => Ok(()),
            AX_API_DISABLED => Err(denied()),
            e => Err(CaptureError::Failed(format!(
                "the app did not let its window leave full screen (Accessibility error {e})"
            ))),
        }
    }

    pub(super) fn set_position(win: &WindowInfo, x: f64, y: f64) -> Result<(), CaptureError> {
        if !trusted() {
            return Err(denied());
        }
        let el = find(win)?;
        let at = CGPoint { x, y };
        // SAFETY: a CGPoint read by AXValueCreate during the call.
        let value = Owned(unsafe { AXValueCreate(AX_VALUE_CGPOINT, (&raw const at).cast()) });
        let attr = cfstr(c"AXPosition");
        // SAFETY: live element, attribute name and value.
        match unsafe { AXUIElementSetAttributeValue(el.0, attr.0, value.0) } {
            0 => Ok(()),
            AX_API_DISABLED => Err(denied()),
            e => Err(CaptureError::Failed(format!(
                "the app did not let its window be moved (Accessibility error {e})"
            ))),
        }
    }

    /// Puts the window in front of its app's windows and its app in front (best effort).
    pub(super) fn raise(win: &WindowInfo) {
        if !trusted() || win.pid == 0 {
            return;
        }
        // SAFETY: creates an element for a process id (any value is accepted).
        let app = Owned(unsafe { AXUIElementCreateApplication(win.pid as i32) });
        let front = cfstr(c"AXFrontmost");
        // SAFETY: live element, attribute name and a CoreFoundation constant.
        unsafe { AXUIElementSetAttributeValue(app.0, front.0, kCFBooleanTrue) };
        if let Ok(el) = find(win) {
            let action = cfstr(c"AXRaise");
            // SAFETY: live element and action name.
            unsafe { AXUIElementPerformAction(el.0, action.0) };
        }
    }

    /// The window's rectangle, wherever it is: a window in full screen has a Space of its own, and a window that
    /// leaves it may go back to a Space that is not shown.
    pub(super) fn rect(win: &WindowInfo) -> Option<Rect> {
        crate::window_list::mac_window(win.id).map(|w| w.rect)
    }

    pub(super) fn grab(win: &WindowInfo) -> Result<RgbaImage, CaptureError> {
        grab_window(win.id)
    }

    /// `screencapture -l`: the window alone, without its shadow, even behind other windows.
    pub(super) fn grab_window(id: u64) -> Result<RgbaImage, CaptureError> {
        let dir = tempfile::Builder::new()
            .prefix("sc-capture-")
            .tempdir()
            .map_err(|e| CaptureError::Failed(format!("cannot create a temporary folder: {e}")))?;
        let out = dir.path().join("window.png");
        let status = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-o", "-l", &id.to_string()])
            .arg(&out)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| CaptureError::Failed(format!("cannot start screencapture: {e}")))?;
        if !status.success() || !std::fs::metadata(&out).is_ok_and(|m| m.len() > 0) {
            return Err(match crate::window_list::mac_window(id) {
                Some(w) if w.blocked => CaptureError::Blocked,
                Some(_) => CaptureError::Failed("macOS could not capture the window".into()),
                None => closed(),
            });
        }
        let img = image::open(&out)
            .map_err(|e| CaptureError::Failed(format!("cannot read the capture: {e}")))?;
        Ok(img.into_rgba8())
    }
}

#[cfg(windows)]
mod win32 {
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetWindowRect, IsIconic, IsWindow, IsZoomed, SW_RESTORE, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SetForegroundWindow, SetWindowPos, ShowWindow,
    };

    use super::*;

    fn hwnd(id: u64) -> HWND {
        id as usize as HWND
    }

    fn outer(h: HWND) -> Option<RECT> {
        // SAFETY: RECT is plain data; a bad handle makes the call fail.
        unsafe {
            let mut r: RECT = std::mem::zeroed();
            (GetWindowRect(h, &mut r) != 0).then_some(r)
        }
    }

    /// The visible frame, without the invisible resize borders (the window rectangle when DWM does not say).
    fn visible(h: HWND) -> Option<RECT> {
        // SAFETY: as above.
        unsafe {
            let mut r: RECT = std::mem::zeroed();
            let ok = DwmGetWindowAttribute(
                h,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                &mut r as *mut RECT as *mut _,
                std::mem::size_of::<RECT>() as u32,
            ) == 0;
            if ok { Some(r) } else { outer(h) }
        }
    }

    pub(super) fn bring_to_front(id: u64) {
        let h = hwnd(id);
        // SAFETY: plain calls on a window handle; they fail harmlessly on a bad one.
        unsafe {
            if IsIconic(h) != 0 {
                ShowWindow(h, SW_RESTORE);
            }
            SetForegroundWindow(h);
            BringWindowToTop(h);
        }
    }

    pub(super) fn rect(win: &WindowInfo) -> Option<Rect> {
        let h = hwnd(win.id);
        // SAFETY: IsWindow accepts any value.
        if unsafe { IsWindow(h) } == 0 {
            return None;
        }
        let r = visible(h)?;
        Some(Rect {
            x: f64::from(r.left),
            y: f64::from(r.top),
            w: f64::from(r.right - r.left),
            h: f64::from(r.bottom - r.top),
        })
    }

    pub(super) fn set_size(win: &WindowInfo, w: f64, h: f64) -> Result<(), CaptureError> {
        let hw = hwnd(win.id);
        // SAFETY: plain calls on a window handle.
        unsafe {
            if IsWindow(hw) == 0 {
                return Err(closed());
            }
            // a maximized window keeps its size: give it its normal size first
            if IsZoomed(hw) != 0 || IsIconic(hw) != 0 {
                ShowWindow(hw, SW_RESTORE);
            }
        }
        let (o, v) = (
            outer(hw).ok_or_else(closed)?,
            visible(hw).ok_or_else(closed)?,
        );
        let dx = ((o.right - o.left) - (v.right - v.left)).max(0);
        let dy = ((o.bottom - o.top) - (v.bottom - v.top)).max(0);
        // SAFETY: as above; SetWindowPos takes the size with the invisible borders.
        let ok = unsafe {
            SetWindowPos(
                hw,
                std::ptr::null_mut(),
                0,
                0,
                w.round() as i32 + dx,
                h.round() as i32 + dy,
                SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE,
            )
        };
        if ok == 0 {
            return Err(CaptureError::Failed(
                "Windows did not let the app resize this window (it may run as administrator)"
                    .into(),
            ));
        }
        Ok(())
    }

    pub(super) fn set_position(win: &WindowInfo, x: f64, y: f64) -> Result<(), CaptureError> {
        let hw = hwnd(win.id);
        let (o, v) = (
            outer(hw).ok_or_else(closed)?,
            visible(hw).ok_or_else(closed)?,
        );
        // SAFETY: as in `set_size`; SetWindowPos places the frame with its invisible borders.
        let ok = unsafe {
            SetWindowPos(
                hw,
                std::ptr::null_mut(),
                x.round() as i32 - (v.left - o.left),
                y.round() as i32 - (v.top - o.top),
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            )
        };
        if ok == 0 {
            return Err(CaptureError::Failed(
                "Windows did not let the app move this window (it may run as administrator)".into(),
            ));
        }
        Ok(())
    }

    /// A "full screen" window on Windows is a window without a frame the size of its monitor: it takes another
    /// size like any window.
    pub(super) fn full_screen(_: &WindowInfo) -> bool {
        false
    }

    pub(super) fn set_full_screen(_: &WindowInfo, _: bool) -> Result<(), CaptureError> {
        Ok(())
    }

    /// The visible frame as it is on screen (the window must be in front).
    pub(super) fn grab(win: &WindowInfo) -> Result<RgbaImage, CaptureError> {
        let r = visible(hwnd(win.id)).ok_or_else(closed)?;
        crate::windows::grab_rect(&r)
    }
}

#[cfg(target_os = "linux")]
mod x11 {
    use std::ffi::OsString;
    use std::process::{Command, Stdio};

    use super::*;
    use crate::record::which_tool;

    fn hex(id: u64) -> String {
        format!("0x{id:x}")
    }

    fn run(exe: &str, args: &[OsString]) -> Result<String, CaptureError> {
        let o = Command::new(exe)
            .args(args)
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .map_err(|e| CaptureError::Failed(format!("cannot start {exe}: {e}")))?;
        if !o.status.success() {
            return Err(CaptureError::Failed(format!("{exe} failed")));
        }
        Ok(String::from_utf8_lossy(&o.stdout).into_owned())
    }

    fn args(a: &[&str]) -> Vec<OsString> {
        a.iter().map(OsString::from).collect()
    }

    pub(super) fn bring_to_front(id: u64) {
        let id = hex(id);
        let _ = if which_tool("wmctrl").is_some() {
            run("wmctrl", &args(&["-i", "-a", &id]))
        } else {
            run("xdotool", &args(&["windowactivate", "--sync", &id]))
        };
    }

    pub(super) fn rect(win: &WindowInfo) -> Option<Rect> {
        let info = run("xwininfo", &args(&["-id", &hex(win.id)])).ok()?;
        crate::window_list::parse_xwininfo(&info).map(|w| w.rect)
    }

    pub(super) fn set_size(win: &WindowInfo, w: f64, h: f64) -> Result<(), CaptureError> {
        let (id, w, h) = (hex(win.id), w.round() as i64, h.round() as i64);
        if which_tool("wmctrl").is_some() {
            // a maximized window keeps its size
            let _ = run(
                "wmctrl",
                &args(&[
                    "-i",
                    "-r",
                    &id,
                    "-b",
                    "remove,maximized_vert,maximized_horz",
                ]),
            );
            run(
                "wmctrl",
                &args(&["-i", "-r", &id, "-e", &format!("0,-1,-1,{w},{h}")]),
            )
            .map(drop)
        } else {
            run(
                "xdotool",
                &args(&["windowsize", &id, &w.to_string(), &h.to_string()]),
            )
            .map(drop)
        }
    }

    /// Moves the window (the window manager may place it a frame's width off: [`super::resize`] checks where it went).
    pub(super) fn set_position(win: &WindowInfo, x: f64, y: f64) -> Result<(), CaptureError> {
        let (id, x, y) = (hex(win.id), x.round() as i64, y.round() as i64);
        if which_tool("wmctrl").is_some() {
            run(
                "wmctrl",
                &args(&["-i", "-r", &id, "-e", &format!("0,{x},{y},-1,-1")]),
            )
            .map(drop)
        } else {
            run(
                "xdotool",
                &args(&["windowmove", &id, &x.to_string(), &y.to_string()]),
            )
            .map(drop)
        }
    }

    /// True when the window manager has the window in full screen (`_NET_WM_STATE_FULLSCREEN`).
    pub(super) fn full_screen(win: &WindowInfo) -> bool {
        run("xprop", &args(&["-id", &hex(win.id), "_NET_WM_STATE"]))
            .is_ok_and(|s| is_full_screen(&s))
    }

    pub(super) fn set_full_screen(win: &WindowInfo, on: bool) -> Result<(), CaptureError> {
        let id = hex(win.id);
        if which_tool("wmctrl").is_some() {
            let state = if on {
                "add,fullscreen"
            } else {
                "remove,fullscreen"
            };
            run("wmctrl", &args(&["-i", "-r", &id, "-b", state])).map(drop)
        } else {
            let state = if on { "--add" } else { "--remove" };
            run("xdotool", &args(&["windowstate", state, "FULLSCREEN", &id])).map(drop)
        }
    }

    pub(super) fn grab(win: &WindowInfo) -> Result<RgbaImage, CaptureError> {
        let dir = tempfile::Builder::new()
            .prefix("sc-capture-")
            .tempdir()
            .map_err(|e| CaptureError::Failed(format!("cannot create a temporary folder: {e}")))?;
        let out = dir.path().join("window.png");
        let mut png = OsString::from("png:");
        png.push(&out);
        if which_tool("import").is_some() {
            run(
                "import",
                &[OsString::from("-window"), hex(win.id).into(), png],
            )?;
        } else {
            run(
                "maim",
                &[
                    OsString::from("-i"),
                    win.id.to_string().into(),
                    out.clone().into(),
                ],
            )?;
        }
        let img = image::open(&out)
            .map_err(|e| CaptureError::Failed(format!("cannot read the capture: {e}")))?;
        Ok(img.into_rgba8())
    }
}

/// Linux X11: true when `xprop`'s output for `_NET_WM_STATE` holds the full screen state.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
pub(crate) fn is_full_screen(xprop: &str) -> bool {
    xprop.split_once('=').is_some_and(|(_, atoms)| {
        atoms
            .split(',')
            .any(|a| a.trim() == "_NET_WM_STATE_FULLSCREEN")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_that_sticks_out_moves_inside_its_screen() {
        let screen = Rect {
            x: 0.0,
            y: 25.0,
            w: 1440.0,
            h: 875.0,
        };
        let r = |x, y, w, h| Rect { x, y, w, h };
        assert_eq!(inside(&r(100.0, 100.0, 640.0, 400.0), &screen), None);
        assert_eq!(
            inside(&r(1000.0, 600.0, 640.0, 400.0), &screen),
            Some((800.0, 500.0))
        );
        assert_eq!(
            inside(&r(-50.0, 0.0, 640.0, 400.0), &screen),
            Some((0.0, 25.0))
        );
        // bigger than the screen: its top left corner on the screen's
        assert_eq!(
            inside(&r(10.0, 40.0, 1600.0, 400.0), &screen),
            Some((0.0, 40.0))
        );
    }

    #[test]
    fn scale_snaps_to_usual_steps() {
        assert_eq!(scale_of((2560, 1600), (1280.0, 800.0)), 2.0);
        assert_eq!(scale_of((1601, 1000), (800.0, 500.0)), 2.0);
        assert_eq!(scale_of((1500, 900), (1000.0, 600.0)), 1.5);
        assert_eq!(scale_of((800, 600), (800.0, 600.0)), 1.0);
        assert_eq!(scale_of((800, 600), (0.0, 0.0)), 1.0);
        assert!((scale_of((1100, 600), (1000.0, 600.0)) - 1.1).abs() < 1e-9);
    }

    #[test]
    fn units_round_up() {
        assert_eq!(units_for(1280, 800, 1.0), (1280.0, 800.0));
        assert_eq!(units_for(1280, 800, 2.0), (640.0, 400.0));
        assert_eq!(units_for(1281, 801, 2.0), (641.0, 401.0));
        assert_eq!(units_for(1000, 1000, 1.5), (667.0, 667.0));
        assert_eq!(units_for(1, 1, 2.0), (1.0, 1.0));
    }

    #[test]
    fn slack_follows_the_scale() {
        assert_eq!(slack(1.0), 1);
        assert_eq!(slack(1.5), 2);
        assert_eq!(slack(2.0), 2);
    }

    fn img(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_pixel(w, h, image::Rgba([1, 2, 3, 255]))
    }

    #[test]
    fn full_screen_state_is_read_from_xprop() {
        assert!(is_full_screen(
            "_NET_WM_STATE(ATOM) = _NET_WM_STATE_FOCUSED, _NET_WM_STATE_FULLSCREEN\n"
        ));
        assert!(!is_full_screen(
            "_NET_WM_STATE(ATOM) = _NET_WM_STATE_MAXIMIZED_VERT, _NET_WM_STATE_MAXIMIZED_HORZ\n"
        ));
        assert!(!is_full_screen("_NET_WM_STATE:  not found.\n"));
    }

    #[test]
    fn fit_cuts_a_rounding_pixel() {
        let s = fit(img(1282, 802), 1281, 801, 2);
        assert!(s.exact);
        assert_eq!(s.image.dimensions(), (1281, 801));
        let s = fit(img(800, 600), 800, 600, 1);
        assert!(s.exact);
        assert_eq!(s.image.dimensions(), (800, 600));
    }

    #[test]
    fn fit_keeps_a_size_the_app_chose() {
        // too big: a minimum size; too small: a maximum size
        let s = fit(img(1000, 700), 800, 600, 2);
        assert!(!s.exact);
        assert_eq!(s.image.dimensions(), (1000, 700));
        let s = fit(img(799, 600), 800, 600, 2);
        assert!(!s.exact);
        assert_eq!(s.image.dimensions(), (799, 600));
    }

    #[test]
    fn same_size_allows_half_a_unit() {
        assert!(same_size((640.2, 400.0), (640.0, 400.0)));
        assert!(!same_size((641.0, 400.0), (640.0, 400.0)));
    }

    #[test]
    fn bad_sizes_are_refused() {
        let w = WindowInfo {
            rect: Rect {
                x: 0.0,
                y: 0.0,
                w: 100.0,
                h: 100.0,
            },
            app: String::new(),
            title: String::new(),
            id: 1,
            pid: 1,
            blocked: false,
        };
        assert!(matches!(
            capture(&w, 0, 10, true),
            Err(CaptureError::Failed(_))
        ));
        assert!(matches!(
            capture(&w, 10, MAX_SIDE + 1, true),
            Err(CaptureError::Failed(_))
        ));
    }
}
