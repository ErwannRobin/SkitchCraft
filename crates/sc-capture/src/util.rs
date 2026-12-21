//! Portable helpers: pixel conversion, polling with cancellation, display picking, tool arguments.
//! Some items are used by one platform only.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::ffi::OsString;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use image::RgbaImage;

use crate::record::Rect;
use crate::{CaptureError, CaptureMode};

/// Converts BGRA to RGBA in place and forces alpha to 255 (GDI leaves alpha undefined).
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn bgra_to_rgba_opaque(buf: &mut [u8]) {
    for px in buf.as_chunks_mut::<4>().0 {
        px.swap(0, 2);
        px[3] = 255;
    }
}

/// Wraps raw RGBA8 pixels, checking the length.
pub(crate) fn rgba_image(
    width: u32,
    height: u32,
    pixels: Vec<u8>,
) -> Result<RgbaImage, CaptureError> {
    RgbaImage::from_raw(width, height, pixels)
        .ok_or_else(|| CaptureError::Failed("pixel buffer does not match the image size".into()))
}

/// Result of one poll step.
pub(crate) enum Step<T> {
    Done(T),
    Wait,
}

/// Calls `step` every `interval` until it returns `Done`. `Err(Cancelled)` when `cancel` is raised;
/// `Ok(None)` when `timeout` passes first.
pub(crate) fn poll_until<T>(
    cancel: &AtomicBool,
    interval: Duration,
    timeout: Option<Duration>,
    mut step: impl FnMut() -> Result<Step<T>, CaptureError>,
) -> Result<Option<T>, CaptureError> {
    let start = Instant::now();
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(CaptureError::Cancelled);
        }
        if let Step::Done(v) = step()? {
            return Ok(Some(v));
        }
        if timeout.is_some_and(|t| start.elapsed() >= t) {
            return Ok(None);
        }
        std::thread::sleep(interval);
    }
}

/// A running child process, abstracted so cancellation can be tested without one.
pub(crate) trait Waitable {
    /// `Some(success)` once the process exited.
    fn try_exit(&mut self) -> std::io::Result<Option<bool>>;
    fn kill_now(&mut self) -> std::io::Result<()>;
}

impl Waitable for std::process::Child {
    fn try_exit(&mut self) -> std::io::Result<Option<bool>> {
        Ok(self.try_wait()?.map(|s| s.success()))
    }
    fn kill_now(&mut self) -> std::io::Result<()> {
        self.kill()?;
        self.wait().map(|_| ())
    }
}

/// Waits for the child (polling), returning whether it exited successfully. When `cancel` is raised
/// the child is killed and `Cancelled` returned.
pub(crate) fn wait_child(
    child: &mut impl Waitable,
    cancel: &AtomicBool,
    interval: Duration,
) -> Result<bool, CaptureError> {
    let res = poll_until(cancel, interval, None, || {
        match child
            .try_exit()
            .map_err(|e| CaptureError::Failed(format!("waiting for the capture tool: {e}")))?
        {
            Some(ok) => Ok(Step::Done(ok)),
            None => Ok(Step::Wait),
        }
    });
    match res {
        Ok(Some(ok)) => Ok(ok),
        Ok(None) => Err(CaptureError::Failed("capture tool timed out".into())),
        Err(e) => {
            let _ = child.kill_now();
            Err(e)
        }
    }
}

/// How long the overlay process may take to appear; later sightings are ignored (fallback cap applies).
pub(crate) const OVERLAY_APPEAR: Duration = Duration::from_secs(3);
/// Hard limit while the overlay process is tracked.
pub(crate) const OVERLAY_HARD_TIMEOUT: Duration = Duration::from_secs(60);
/// Limit when the overlay process was never seen (other Windows versions).
pub(crate) const OVERLAY_FALLBACK_TIMEOUT: Duration = Duration::from_secs(30);

/// What to do after one look at the snipping overlay.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) enum OverlayDecision {
    Wait,
    /// The clipboard changed: read the image.
    Clipboard,
    /// The overlay is gone and the clipboard did not change.
    Dismissed,
    TimedOut,
}

/// Tracks the overlay process across polls. Sample `running` before `seq_changed`, so a clipboard
/// change made just before the process exits is not mistaken for a dismissal.
#[derive(Debug, Default)]
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) struct OverlayWatch {
    seen: bool,
}

#[cfg_attr(not(windows), allow(dead_code))]
impl OverlayWatch {
    pub(crate) fn decide(
        &mut self,
        overlay_running: bool,
        seq_changed: bool,
        elapsed: Duration,
    ) -> OverlayDecision {
        if seq_changed {
            return OverlayDecision::Clipboard;
        }
        if overlay_running && elapsed < OVERLAY_APPEAR {
            self.seen = true;
        }
        if self.seen {
            if !overlay_running {
                return OverlayDecision::Dismissed;
            }
            if elapsed >= OVERLAY_HARD_TIMEOUT {
                return OverlayDecision::TimedOut;
            }
        } else if elapsed >= OVERLAY_FALLBACK_TIMEOUT {
            return OverlayDecision::TimedOut;
        }
        OverlayDecision::Wait
    }
}

/// A display rectangle in global points (origin top-left).
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct DisplayRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// 1-based index of the display containing the point (`screencapture -D` numbering).
pub(crate) fn display_index_at(displays: &[DisplayRect], x: f64, y: f64) -> Option<u32> {
    displays
        .iter()
        .position(|d| x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h)
        .map(|i| i as u32 + 1)
}

/// A rectangle on whole units: x, y, width and height, at least 1 x 1. The edges are rounded, so the same rectangle
/// always gives the same pixels.
pub(crate) fn whole_rect(r: Rect) -> (i32, i32, u32, u32) {
    // halves always go up (`f64::round` sends them away from 0), so a move by whole units never changes the size
    let round = |v: f64| (v + 0.5).floor();
    let (x0, y0) = (round(r.x), round(r.y));
    let (x1, y1) = (round(r.x + r.w), round(r.y + r.h));
    (
        x0 as i32,
        y0 as i32,
        (x1 - x0).max(1.0) as u32,
        (y1 - y0).max(1.0) as u32,
    )
}

/// Arguments for `/usr/sbin/screencapture` of a rectangle in global points (silent, PNG to `out`).
pub(crate) fn screencapture_rect_args(r: Rect, out: &Path) -> Vec<OsString> {
    let (x, y, w, h) = whole_rect(r);
    vec![
        "-x".into(),
        "-R".into(),
        format!("{x},{y},{w},{h}").into(),
        out.as_os_str().to_owned(),
    ]
}

/// Arguments for `/usr/sbin/screencapture` (silent, PNG to `out`).
pub(crate) fn screencapture_args(
    mode: CaptureMode,
    display: Option<u32>,
    out: &Path,
) -> Vec<OsString> {
    let mut a: Vec<OsString> = vec!["-x".into()];
    match mode {
        CaptureMode::Screen => match display {
            Some(n) => {
                a.push("-D".into());
                a.push(n.to_string().into());
            }
            None => a.push("-m".into()), // main display only
        },
        CaptureMode::Window => a.extend(["-i", "-W", "-o"].map(OsString::from)),
        CaptureMode::Region => a.extend(["-i", "-s"].map(OsString::from)),
    }
    a.push(out.as_os_str().to_owned());
    a
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn bgra_swaps_and_opaque() {
        let mut px = [1u8, 2, 3, 0, 10, 20, 30, 7];
        bgra_to_rgba_opaque(&mut px);
        assert_eq!(px, [3, 2, 1, 255, 30, 20, 10, 255]);
    }

    #[test]
    fn rgba_image_checks_length() {
        assert!(rgba_image(2, 1, vec![0; 8]).is_ok());
        assert!(rgba_image(2, 2, vec![0; 8]).is_err());
    }

    #[test]
    fn args_per_mode() {
        let out = Path::new("/tmp/x.png");
        let s = |v: Vec<OsString>| {
            v.iter()
                .map(|o| o.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            s(screencapture_args(CaptureMode::Screen, Some(2), out)),
            ["-x", "-D", "2", "/tmp/x.png"]
        );
        assert_eq!(
            s(screencapture_args(CaptureMode::Screen, None, out)),
            ["-x", "-m", "/tmp/x.png"]
        );
        assert_eq!(
            s(screencapture_args(CaptureMode::Window, None, out)),
            ["-x", "-i", "-W", "-o", "/tmp/x.png"]
        );
        assert_eq!(
            s(screencapture_args(CaptureMode::Region, None, out)),
            ["-x", "-i", "-s", "/tmp/x.png"]
        );
    }

    #[test]
    fn rect_args_keep_whole_points() {
        let r = Rect {
            x: -200.4,
            y: 10.6,
            w: 300.0,
            h: 200.2,
        };
        assert_eq!(whole_rect(r), (-200, 11, 300, 200));
        assert_eq!(
            screencapture_rect_args(r, Path::new("/tmp/x.png")),
            ["-x", "-R", "-200,11,300,200", "/tmp/x.png"].map(OsString::from)
        );
        let half = |x| Rect {
            x,
            y: 0.0,
            w: 10.0,
            h: 5.0,
        };
        assert_eq!(whole_rect(half(-3.5)), (-3, 0, 10, 5));
        assert_eq!(whole_rect(half(3.5)), (4, 0, 10, 5));
        let empty = Rect {
            w: 0.0,
            h: 0.0,
            ..r
        };
        assert_eq!(whole_rect(empty), (-200, 11, 1, 1));
    }

    #[test]
    fn display_under_point() {
        let d = |x, y, w, h| DisplayRect { x, y, w, h };
        let list = [
            d(0.0, 0.0, 1440.0, 900.0),
            d(1440.0, -200.0, 1920.0, 1080.0),
        ];
        assert_eq!(display_index_at(&list, 10.0, 10.0), Some(1));
        assert_eq!(display_index_at(&list, 1500.0, -100.0), Some(2));
        assert_eq!(display_index_at(&list, 1440.0, 0.0), Some(2));
        assert_eq!(display_index_at(&list, -5.0, 0.0), None);
    }

    struct Fake {
        polls_until_exit: u32,
        killed: bool,
        ok: bool,
    }
    impl Waitable for Fake {
        fn try_exit(&mut self) -> std::io::Result<Option<bool>> {
            if self.polls_until_exit == 0 {
                return Ok(Some(self.ok));
            }
            self.polls_until_exit -= 1;
            Ok(None)
        }
        fn kill_now(&mut self) -> std::io::Result<()> {
            self.killed = true;
            Ok(())
        }
    }

    #[test]
    fn wait_child_returns_exit_status() {
        let cancel = AtomicBool::new(false);
        let mut c = Fake {
            polls_until_exit: 3,
            killed: false,
            ok: true,
        };
        assert!(wait_child(&mut c, &cancel, Duration::from_millis(1)).unwrap());
        assert!(!c.killed);
    }

    #[test]
    fn wait_child_kills_on_cancel() {
        let cancel = Arc::new(AtomicBool::new(false));
        let raiser = cancel.clone();
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(30));
            raiser.store(true, Ordering::Relaxed);
        });
        let mut c = Fake {
            polls_until_exit: u32::MAX,
            killed: false,
            ok: true,
        };
        let err = wait_child(&mut c, &cancel, Duration::from_millis(2)).unwrap_err();
        t.join().unwrap();
        assert!(matches!(err, CaptureError::Cancelled));
        assert!(c.killed);
    }

    #[test]
    fn poll_until_times_out_and_completes() {
        let cancel = AtomicBool::new(false);
        let r: Option<()> = poll_until(
            &cancel,
            Duration::from_millis(1),
            Some(Duration::from_millis(10)),
            || Ok(Step::Wait),
        )
        .unwrap();
        assert!(r.is_none());
        let mut n = 0;
        let r = poll_until(&cancel, Duration::from_millis(1), None, || {
            n += 1;
            Ok(if n == 3 { Step::Done(n) } else { Step::Wait })
        })
        .unwrap();
        assert_eq!(r, Some(3));
    }

    #[test]
    fn overlay_dismissed_after_seen() {
        let mut w = OverlayWatch::default();
        let ms = Duration::from_millis;
        assert_eq!(w.decide(false, false, ms(100)), OverlayDecision::Wait);
        assert_eq!(w.decide(true, false, ms(500)), OverlayDecision::Wait);
        assert_eq!(w.decide(true, false, ms(5000)), OverlayDecision::Wait);
        assert_eq!(w.decide(false, false, ms(6000)), OverlayDecision::Dismissed);
    }

    #[test]
    fn overlay_clipboard_wins_over_exit() {
        let mut w = OverlayWatch::default();
        let t = Duration::from_secs(2);
        assert_eq!(w.decide(true, false, t), OverlayDecision::Wait);
        assert_eq!(w.decide(false, true, t), OverlayDecision::Clipboard);
    }

    #[test]
    fn overlay_never_seen_uses_fallback_cap() {
        let mut w = OverlayWatch::default();
        assert_eq!(
            w.decide(false, false, Duration::from_secs(29)),
            OverlayDecision::Wait
        );
        assert_eq!(
            w.decide(false, false, Duration::from_secs(30)),
            OverlayDecision::TimedOut
        );
    }

    #[test]
    fn overlay_hard_timeout_when_it_never_exits() {
        let mut w = OverlayWatch::default();
        assert_eq!(
            w.decide(true, false, Duration::from_secs(1)),
            OverlayDecision::Wait
        );
        assert_eq!(
            w.decide(true, false, Duration::from_secs(59)),
            OverlayDecision::Wait
        );
        assert_eq!(
            w.decide(true, false, Duration::from_secs(60)),
            OverlayDecision::TimedOut
        );
    }
}
