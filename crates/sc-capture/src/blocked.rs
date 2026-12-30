//! Windows that block screenshots (`SetWindowDisplayAffinity` on Windows, `NSWindow.sharingType = .none` on macOS): the
//! system leaves them out of a capture, or draws them black, and only their own app can lift that. The app says so
//! rather than leave a hole unexplained. Linux: nothing is reported.

use crate::record::Rect;
use crate::window_list::WindowInfo;

/// True when the window `id` (as [`crate::window_list`] gives it) blocks screenshots.
pub fn window(id: u64) -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::window_list::mac_window(id).is_some_and(|w| w.blocked)
    }
    #[cfg(windows)]
    {
        crate::windows::blocks_capture(id)
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = id;
        false
    }
}

/// True when another app's window that blocks screenshots shows in `area` (the units of [`crate::capture_rect`]).
pub fn in_rect(area: Rect) -> bool {
    // Linux has no such windows: not worth listing them
    cfg!(any(target_os = "macos", windows))
        && shows(
            &crate::window_list::list_with_own(),
            area,
            std::process::id(),
        )
}

/// As [`in_rect`], for the screen that [`crate::capture`] takes in [`crate::CaptureMode::Screen`].
pub fn on_screen() -> bool {
    #[cfg(target_os = "macos")]
    let screen = crate::macos::screen_rect();
    #[cfg(windows)]
    let screen = crate::windows::screen_rect().ok().map(|r| Rect {
        x: r.left as f64,
        y: r.top as f64,
        w: (r.right - r.left) as f64,
        h: (r.bottom - r.top) as f64,
    });
    #[cfg(not(any(target_os = "macos", windows)))]
    let screen = None;
    screen.is_some_and(in_rect)
}

/// Points looked at along each side of the part of a window that is in the area.
const SAMPLES: u32 = 24;

/// True when a window of `list` (front to back) that blocks screenshots, not one of the process `me`, can be seen in
/// `area`: it is the front window at one of the points looked at.
fn shows(list: &[WindowInfo], area: Rect, me: u32) -> bool {
    let has = |r: &Rect, x: f64, y: f64| x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    list.iter().enumerate().any(|(i, w)| {
        let (x0, y0) = (w.rect.x.max(area.x), w.rect.y.max(area.y));
        let x1 = (w.rect.x + w.rect.w).min(area.x + area.w);
        let y1 = (w.rect.y + w.rect.h).min(area.y + area.h);
        if x1 <= x0 || y1 <= y0 || !w.blocked || w.pid == me {
            return false;
        }
        let at = |k: u32| (f64::from(k) + 0.5) / f64::from(SAMPLES);
        (0..SAMPLES * SAMPLES).any(|k| {
            let x = x0 + (x1 - x0) * at(k % SAMPLES);
            let y = y0 + (y1 - y0) * at(k / SAMPLES);
            !list[..i].iter().any(|front| has(&front.rect, x, y))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64) -> Rect {
        Rect { x, y, w, h }
    }

    /// The process of [`win`]'s windows, and this one.
    const OTHER: u32 = 1;
    const ME: u32 = 2;

    fn win(blocked: bool, rect: Rect) -> WindowInfo {
        WindowInfo {
            rect,
            app: String::new(),
            title: String::new(),
            id: 0,
            pid: OTHER,
            blocked,
        }
    }

    #[test]
    fn a_blocked_window_in_the_area_is_found() {
        let at = rect(100.0, 100.0, 200.0, 200.0);
        let area = rect(0.0, 0.0, 150.0, 150.0);
        assert!(shows(&[win(true, at)], area, ME));
        assert!(!shows(&[win(false, at)], area, ME));
        // beside the area
        assert!(!shows(&[win(true, at)], rect(0.0, 0.0, 100.0, 100.0), ME));
        // this app's own (the recording bar)
        assert!(!shows(&[win(true, at)], area, OTHER));
    }

    #[test]
    fn a_covered_window_is_not_reported() {
        let area = rect(0.0, 0.0, 500.0, 500.0);
        let back = win(true, rect(100.0, 100.0, 200.0, 200.0));
        // covered by two windows side by side
        let left = win(false, rect(50.0, 50.0, 150.0, 300.0));
        let right = win(false, rect(200.0, 50.0, 150.0, 300.0));
        assert!(!shows(&[left.clone(), right, back.clone()], area, ME));
        // half of it still shows
        assert!(shows(&[left.clone(), back.clone()], area, ME));
        // the other window is behind it
        assert!(shows(&[back, left], area, ME));
    }
}
