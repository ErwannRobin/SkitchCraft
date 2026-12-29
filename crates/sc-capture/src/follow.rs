//! Where a window is now, asked many times a second while a recording follows it (see
//! [`Area::Window`](crate::record::Area)): one cheap system query for one window, unlike the listing of
//! [`crate::window_list`].

use crate::record::Rect;

/// A followed window, now.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WindowNow {
    /// On screen, there (the units of [`Rect`], the rectangle [`crate::window_list`] gives).
    Shown(Rect),
    /// Minimized, hidden, or on a desktop (Space) that is not shown.
    Hidden,
    /// Closed.
    Gone,
}

/// Where the window `id` ([`crate::window_list::WindowInfo::id`]) is now.
pub fn now(id: u64) -> WindowNow {
    platform::now(id)
}

#[cfg(target_os = "macos")]
pub(crate) use platform::rect_of;

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::c_void;

    use super::{Rect, WindowNow};

    type CFTypeRef = *const c_void;

    /// `CGRect` on 64-bit systems.
    #[repr(C)]
    #[derive(Default)]
    struct CGRect {
        x: f64,
        y: f64,
        w: f64,
        h: f64,
    }

    /// `kCGWindowListOptionIncludingWindow`: that window alone, on screen or not.
    const INCLUDING_WINDOW: u32 = 1 << 3;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, window: u32) -> CFTypeRef;
        fn CGRectMakeWithDictionaryRepresentation(dict: CFTypeRef, rect: *mut CGRect) -> bool;
        static kCGWindowBounds: CFTypeRef;
        static kCGWindowIsOnscreen: CFTypeRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFArrayGetCount(array: CFTypeRef) -> isize;
        fn CFArrayGetValueAtIndex(array: CFTypeRef, i: isize) -> CFTypeRef;
        fn CFDictionaryGetValue(dict: CFTypeRef, key: CFTypeRef) -> CFTypeRef;
        fn CFBooleanGetValue(b: CFTypeRef) -> u8;
        fn CFRelease(p: CFTypeRef);
    }

    /// The rectangle that `dict` is the dictionary form of.
    ///
    /// # Safety
    /// `dict` is a valid CFDictionary, or null.
    pub(crate) unsafe fn rect_of(dict: CFTypeRef) -> Option<Rect> {
        let mut r = CGRect::default();
        // SAFETY: the caller's; the conversion checks what is in the dictionary.
        let known =
            !dict.is_null() && unsafe { CGRectMakeWithDictionaryRepresentation(dict, &mut r) };
        known.then_some(Rect {
            x: r.x,
            y: r.y,
            w: r.w,
            h: r.h,
        })
    }

    pub(super) fn now(id: u64) -> WindowNow {
        let Ok(id) = u32::try_from(id) else {
            return WindowNow::Gone;
        };
        // SAFETY: the list is a CFArray of CFDictionaries this code owns until it releases it; the values read are
        // borrowed from it and checked for null. The bounds are a dictionary, the on-screen flag a CFBoolean that is
        // absent for a window that is not on screen.
        unsafe {
            let list = CGWindowListCopyWindowInfo(INCLUDING_WINDOW, id);
            if list.is_null() {
                return WindowNow::Gone;
            }
            let found = if CFArrayGetCount(list) < 1 {
                WindowNow::Gone
            } else {
                let info = CFArrayGetValueAtIndex(list, 0);
                let shown = CFDictionaryGetValue(info, kCGWindowIsOnscreen);
                if shown.is_null() || CFBooleanGetValue(shown) == 0 {
                    WindowNow::Hidden
                } else {
                    rect_of(CFDictionaryGetValue(info, kCGWindowBounds))
                        .map_or(WindowNow::Hidden, WindowNow::Shown)
                }
            };
            CFRelease(list);
            found
        }
    }
}

#[cfg(windows)]
mod platform {
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, IsIconic, IsWindow, IsWindowVisible,
    };

    use super::{Rect, WindowNow};

    pub(super) fn now(id: u64) -> WindowNow {
        let h = id as usize as HWND;
        // SAFETY: plain queries that fail harmlessly on a bad handle; RECT is plain data.
        unsafe {
            if IsWindow(h) == 0 {
                return WindowNow::Gone;
            }
            if IsWindowVisible(h) == 0 || IsIconic(h) != 0 {
                return WindowNow::Hidden;
            }
            let mut r: RECT = std::mem::zeroed();
            // the visible frame, without the invisible resize borders, as the window list gives it
            if DwmGetWindowAttribute(
                h,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                &mut r as *mut RECT as *mut _,
                std::mem::size_of::<RECT>() as u32,
            ) != 0
                && GetWindowRect(h, &mut r) == 0
            {
                return WindowNow::Hidden;
            }
            WindowNow::Shown(Rect {
                x: f64::from(r.left),
                y: f64::from(r.top),
                w: f64::from(r.right - r.left),
                h: f64::from(r.bottom - r.top),
            })
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use std::sync::Mutex;

    use x11rb::errors::ReplyError;
    use x11rb::protocol::xproto::{ConnectionExt, MapState};
    use x11rb::rust_connection::RustConnection;

    use super::{Rect, WindowNow};

    /// The connection to the X server, kept from one query to the next.
    static X11: Mutex<Option<RustConnection>> = Mutex::new(None);

    pub(super) fn now(id: u64) -> WindowNow {
        let Ok(id) = u32::try_from(id) else {
            return WindowNow::Gone;
        };
        let mut x11 = X11.lock().unwrap_or_else(|e| e.into_inner());
        if x11.is_none() {
            *x11 = x11rb::connect(None).ok().map(|(conn, _)| conn);
        }
        let Some(conn) = x11.as_ref() else {
            return WindowNow::Hidden;
        };
        match ask(conn, id) {
            Ok(now) => now,
            // no such window
            Err(ReplyError::X11Error(_)) => WindowNow::Gone,
            Err(ReplyError::ConnectionError(_)) => {
                *x11 = None;
                WindowNow::Hidden
            }
        }
    }

    fn ask(conn: &RustConnection, id: u32) -> Result<WindowNow, ReplyError> {
        let attributes = conn.get_window_attributes(id)?;
        let geometry = conn.get_geometry(id)?;
        let state = attributes.reply()?.map_state;
        let g = geometry.reply()?;
        // the window manager's frame is its parent: its own position is relative to that
        let at = conn.translate_coordinates(id, g.root, 0, 0)?.reply()?;
        if state != MapState::VIEWABLE {
            return Ok(WindowNow::Hidden);
        }
        Ok(WindowNow::Shown(Rect {
            x: f64::from(at.dst_x),
            y: f64::from(at.dst_y),
            w: f64::from(g.width),
            h: f64::from(g.height),
        }))
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod platform {
    pub(super) fn now(_: u64) -> super::WindowNow {
        super::WindowNow::Gone
    }
}
