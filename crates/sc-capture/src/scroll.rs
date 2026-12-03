//! Scrolling capture: one tall picture of an area whose content scrolls (a long web page, a chat, a document).
//!
//! The app picks the area; the user then scrolls it by hand while [`capture`] grabs it over and over, until they say
//! it is done (or cancel), or the picture reaches [`MAX_HEIGHT`]. Each grab that moved adds the rows that came into
//! view; a grab that does not line up (scrolled back up, or too fast) adds nothing, and the next ones are matched
//! against the last grab that did, so scrolling back to where the picture ends goes on from there.
//!
//! [`Stitcher`] glues the grabs together (pure code, no system calls):
//! 1. between two grabs, the rows that did not change at the top and at the bottom are fixed bars (a header, a
//!    footer): they are kept once, the header from the first grab, the footer from the last;
//! 2. the columns that did not change (a sidebar, the margins) are left out of the matching;
//! 3. each row of the middle part gets a hash; the shift that lines up the most rows of the new grab with the old one
//!    is how far the content moved; plain rows (one colour) are not counted, they match anywhere;
//! 4. only the rows that came into view are added.
//!
//! - macOS 12.3+: a ScreenCaptureKit stream grabs the area.
//! - Elsewhere: [`crate::CaptureError::Unavailable`].

use std::sync::atomic::AtomicBool;

use image::{Rgba, RgbaImage};

/// The tallest picture a scrolling capture makes, in pixels.
pub const MAX_HEIGHT: u32 = 30_000;
/// A band of fixed rows (header or footer) is at most this part of the grab's height.
const MAX_BAND: f64 = 0.4;
/// Part of the overlapping rows with content that must match for a shift to be taken.
const MIN_MATCH: f64 = 0.9;
/// Fewest rows with content that must match for a shift to be taken.
const MIN_ROWS: usize = 6;

/// A scrolling capture.
#[derive(Debug)]
pub struct ScrollShot {
    pub image: RgbaImage,
    /// False when the picture reached [`MAX_HEIGHT`] before the user was done.
    pub complete: bool,
}

/// What a new grab did, compared with the one before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// The content moved up by this many pixels; the new rows were added.
    Moved(u32),
    /// Nothing moved.
    Still,
    /// The content moved down (scrolled back up): nothing was added.
    Backwards(u32),
    /// The grabs do not line up (another size, too far, changed content): nothing was added.
    Lost,
}

/// Glues grabs of the same area into one tall picture.
///
/// The picture is `body` followed by the rows of `last` from `tail` down: `body` holds the rows that no later grab can
/// change, `last[tail..]` the newest rows and the footer.
pub struct Stitcher {
    width: u32,
    height: u32,
    body: Vec<u8>,
    last: RgbaImage,
    tail: u32,
    /// Fixed rows at the top and the bottom, found at the first move.
    bands: Option<(u32, u32)>,
    /// Columns on the right left out of the matching (the scroll bar).
    ignore_right: u32,
}

impl Stitcher {
    /// Starts with the first grab. `ignore_right`: columns on the right left out of the matching (where a scroll bar
    /// shows while scrolling).
    pub fn new(first: RgbaImage, ignore_right: u32) -> Self {
        let (width, height) = first.dimensions();
        Self {
            width,
            height,
            body: Vec::new(),
            last: first,
            tail: 0,
            bands: None,
            ignore_right: ignore_right.min(width / 4),
        }
    }

    /// Height of the picture so far, in pixels.
    pub fn height(&self) -> u32 {
        self.body_rows() + self.height - self.tail
    }

    fn body_rows(&self) -> u32 {
        (self.body.len() / (self.width as usize * 4)) as u32
    }

    /// The fixed rows at the top and the bottom, once known.
    pub fn bands(&self) -> Option<(u32, u32)> {
        self.bands
    }

    /// Adds a new grab. `expected`: how far the content should have moved (pixels), which picks between shifts that
    /// match equally well (repeated content).
    pub fn push(&mut self, next: RgbaImage, expected: Option<u32>) -> Step {
        if next.dimensions() != (self.width, self.height) {
            return Step::Lost;
        }
        if next.as_raw() == self.last.as_raw() {
            return Step::Still;
        }
        let (top, bottom) = fixed_bands(&self.last, &next, self.ignore_right);
        let Some(cols) = moving_columns(&self.last, &next, top, bottom, self.ignore_right) else {
            return Step::Still;
        };
        let rows = top..self.height - bottom;
        let old = row_keys(&self.last, rows.clone(), &cols);
        let new = row_keys(&next, rows, &cols);
        let d = match best_shift(&old, &new, expected) {
            Some(d) => d,
            None => {
                return match best_shift(&new, &old, expected) {
                    Some(d) => Step::Backwards(d as u32),
                    None => Step::Lost,
                };
            }
        };
        let d = d as u32;
        // the fixed bars are those of the first move; a bar that shows later (a header that sticks once scrolled)
        // only lowers the matching, its rows are never added (only rows that come into view at the bottom are)
        let (_, bottom) = *self.bands.get_or_insert((top, bottom));
        let end = self.height - bottom;
        if d >= end || self.tail > end {
            return Step::Lost;
        }
        let w = self.width as usize * 4;
        self.body
            .extend_from_slice(&self.last.as_raw()[self.tail as usize * w..end as usize * w]);
        self.tail = end - d;
        self.last = next;
        Step::Moved(d)
    }

    /// Width of the picture, in pixels.
    pub fn width(&self) -> u32 {
        self.width
    }

    /// The pixel of the picture so far at `x`, `y` (inside [`Self::width`] x [`Self::height`]).
    fn pixel(&self, x: u32, y: u32) -> Rgba<u8> {
        let body = self.body_rows();
        if y < body {
            let i = (y as usize * self.width as usize + x as usize) * 4;
            Rgba([
                self.body[i],
                self.body[i + 1],
                self.body[i + 2],
                self.body[i + 3],
            ])
        } else {
            *self.last.get_pixel(x, y - body + self.tail)
        }
    }

    /// A small copy of the picture so far, at most `max_w` x `max_h` (never larger than the picture): nearest pixels,
    /// cheap enough to draw after every grab.
    pub fn preview(&self, max_w: u32, max_h: u32) -> RgbaImage {
        let h = self.height();
        let s = (f64::from(max_w.max(1)) / f64::from(self.width))
            .min(f64::from(max_h.max(1)) / f64::from(h))
            .min(1.0);
        let pw = ((f64::from(self.width) * s).round() as u32).max(1);
        let ph = ((f64::from(h) * s).round() as u32).max(1);
        RgbaImage::from_fn(pw, ph, |x, y| {
            let sx = (((f64::from(x) + 0.5) / s) as u32).min(self.width - 1);
            let sy = (((f64::from(y) + 0.5) / s) as u32).min(h - 1);
            self.pixel(sx, sy)
        })
    }

    /// The picture, at most `max_height` rows (the bottom is cut).
    pub fn finish(self, max_height: u32) -> RgbaImage {
        let w = self.width as usize * 4;
        let mut px = self.body;
        px.extend_from_slice(&self.last.as_raw()[self.tail as usize * w..]);
        let rows = ((px.len() / w) as u32).min(max_height.max(1));
        px.truncate(rows as usize * w);
        RgbaImage::from_raw(self.width, rows, px).expect("whole rows")
    }
}

/// Rows equal in both grabs at the top and at the bottom (columns left of `width - ignore_right`), each at most
/// [`MAX_BAND`] of the height.
fn fixed_bands(a: &RgbaImage, b: &RgbaImage, ignore_right: u32) -> (u32, u32) {
    let (w, h) = a.dimensions();
    let span = (w - ignore_right) as usize * 4;
    let stride = w as usize * 4;
    let same = |y: u32| {
        let s = y as usize * stride;
        a.as_raw()[s..s + span] == b.as_raw()[s..s + span]
    };
    let max = (f64::from(h) * MAX_BAND) as u32;
    let top = (0..max).take_while(|&y| same(y)).count() as u32;
    let bottom = (0..max).take_while(|&i| same(h - 1 - i)).count() as u32;
    (top, bottom)
}

/// The columns (left of `width - ignore_right`) where a pixel of rows `top..height - bottom` changed between the
/// grabs, as ranges; `None` when none did.
fn moving_columns(
    a: &RgbaImage,
    b: &RgbaImage,
    top: u32,
    bottom: u32,
    ignore_right: u32,
) -> Option<Vec<(u32, u32)>> {
    let (w, h) = a.dimensions();
    let usable = w - ignore_right;
    let stride = w as usize * 4;
    let span = usable as usize * 4;
    let mut moved = vec![false; usable as usize];
    for y in top..h.saturating_sub(bottom) {
        let s = y as usize * stride;
        let (ra, rb) = (&a.as_raw()[s..s + span], &b.as_raw()[s..s + span]);
        if ra == rb {
            continue;
        }
        for ((m, pa), pb) in moved
            .iter_mut()
            .zip(ra.as_chunks::<4>().0)
            .zip(rb.as_chunks::<4>().0)
        {
            *m |= pa != pb;
        }
    }
    let mut ranges = Vec::new();
    let mut start = None;
    for (x, &m) in moved.iter().chain(std::iter::once(&false)).enumerate() {
        match (m, start) {
            (true, None) => start = Some(x as u32),
            (false, Some(s)) => {
                ranges.push((s, x as u32));
                start = None;
            }
            _ => {}
        }
    }
    (!ranges.is_empty()).then_some(ranges)
}

/// A row's hash over the column ranges, `None` when the row is plain (one colour there).
fn row_keys(img: &RgbaImage, rows: std::ops::Range<u32>, cols: &[(u32, u32)]) -> Vec<Option<u64>> {
    let stride = img.width() as usize * 4;
    let raw = img.as_raw();
    rows.map(|y| {
        let row = &raw[y as usize * stride..(y as usize + 1) * stride];
        let pixels = row.as_chunks::<4>().0;
        let first = pixels[cols[0].0 as usize];
        let mut plain = true;
        // FNV-1a over the pixels
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
        for &(x0, x1) in cols {
            for &p in &pixels[x0 as usize..x1 as usize] {
                plain &= p == first;
                hash = (hash ^ u64::from(u32::from_le_bytes(p))).wrapping_mul(0x0100_0000_01b3);
            }
        }
        (!plain).then_some(hash)
    })
    .collect()
}

/// How far the content moved up from `old` to `new` (row keys of the same rows), in rows: the shift `d` where
/// `new[i]` best matches `old[i + d]`. Among the shifts that match well enough, the one nearest `expected`, else the
/// one with the most matching rows. `None` when no shift does.
fn best_shift(old: &[Option<u64>], new: &[Option<u64>], expected: Option<u32>) -> Option<usize> {
    let n = old.len().min(new.len());
    let mut best: Option<(usize, usize)> = None; // (shift, matching rows)
    for d in 1..n {
        let (mut rows, mut ok) = (0usize, 0usize);
        for i in 0..n - d {
            let (a, b) = (old[i + d], new[i]);
            if a.is_none() && b.is_none() {
                continue;
            }
            rows += 1;
            if a == b {
                ok += 1;
            }
        }
        if ok < MIN_ROWS || (ok as f64) < MIN_MATCH * rows as f64 {
            continue;
        }
        let better = match (best, expected) {
            (None, _) => true,
            (Some((bd, _)), Some(e)) => d.abs_diff(e as usize) < bd.abs_diff(e as usize),
            (Some((_, bok)), None) => ok > bok,
        };
        if better {
            best = Some((d, ok));
        }
    }
    best.map(|(d, _)| d)
}

/// Grabs `area` (desktop points) over and over while the user scrolls it, until `done` (the picture is returned),
/// `cancel` (`Ok(None)`) or the height limit. `progress` is called with the picture so far after each grab that added
/// rows, and with `lost` true when several grabs in a row did not line up (the user should scroll back to where the
/// picture ends, more slowly).
pub fn capture(
    area: crate::record::Rect,
    done: &AtomicBool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(&Stitcher, bool),
) -> Result<Option<ScrollShot>, crate::CaptureError> {
    #[cfg(target_os = "macos")]
    {
        crate::scroll_mac::capture(area, done, cancel, progress)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (area, done, cancel, progress);
        Err(crate::CaptureError::Unavailable(
            "scrolling capture is only available on macOS".into(),
        ))
    }
}

/// True when this machine can make a scrolling capture.
pub fn available() -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::scroll_mac::available()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A page `w` x `h` with a different pattern on every row (and plain rows every 10th row).
    fn page(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| {
            if y % 10 == 9 {
                Rgba([255, 255, 255, 255])
            } else {
                let v = (y.wrapping_mul(2_654_435_761) ^ x.wrapping_mul(40_503)) as u8;
                Rgba([v, (y % 251) as u8, (y / 251) as u8, 255])
            }
        })
    }

    /// The view of `page` at scroll position `at`, `h` rows, with `head` and `foot` fixed rows drawn over it.
    fn view(page: &RgbaImage, at: u32, h: u32, head: u32, foot: u32) -> RgbaImage {
        let w = page.width();
        RgbaImage::from_fn(w, h, |x, y| {
            if y < head {
                Rgba([10, 20, 200, 255])
            } else if y >= h - foot {
                Rgba([200, 20, (x % 7) as u8, 255])
            } else {
                *page.get_pixel(x, at + y)
            }
        })
    }

    #[test]
    fn stitches_a_page_scrolled_in_steps() {
        let p = page(40, 500);
        let h = 120;
        let mut s = Stitcher::new(view(&p, 0, h, 0, 0), 0);
        let mut at = 0;
        for step in [50, 50, 70, 40] {
            at += step;
            assert_eq!(s.push(view(&p, at, h, 0, 0), Some(step)), Step::Moved(step));
        }
        // the end: nothing moves
        assert_eq!(s.push(view(&p, at, h, 0, 0), Some(50)), Step::Still);
        let out = s.finish(MAX_HEIGHT);
        assert_eq!(out.dimensions(), (40, at + h));
        assert_eq!(out.as_raw(), &view(&p, 0, at + h, 0, 0).into_raw());
    }

    #[test]
    fn keeps_header_and_footer_once() {
        let p = page(32, 400);
        let (h, head, foot) = (100, 12, 8);
        let mut s = Stitcher::new(view(&p, 0, h, head, foot), 0);
        assert_eq!(
            s.push(view(&p, 30, h, head, foot), Some(30)),
            Step::Moved(30)
        );
        assert_eq!(
            s.push(view(&p, 60, h, head, foot), Some(30)),
            Step::Moved(30)
        );
        // the last step is shorter: the page ended
        assert_eq!(
            s.push(view(&p, 75, h, head, foot), Some(30)),
            Step::Moved(15)
        );
        assert_eq!(s.bands(), Some((head, foot)));
        let out = s.finish(MAX_HEIGHT);
        assert_eq!(out.height(), 75 + h);
        // header on top, then the page from the row under it, the footer at the bottom
        let expect = view(&p, 0, 75 + h, head, foot);
        assert_eq!(out.as_raw(), expect.as_raw());
    }

    #[test]
    fn ignores_a_fixed_sidebar_and_the_scroll_bar() {
        let p = page(60, 400);
        let h = 100;
        let at = |y: u32| {
            let mut v = view(&p, y, h, 0, 0);
            // a sidebar with fixed icons on the left, a scroll bar thumb that moves on the right
            for yy in 0..h {
                for x in 0..8 {
                    v.put_pixel(x, yy, Rgba([(yy * 3) as u8, 0, 0, 255]));
                }
                for x in 56..60 {
                    let thumb = yy >= y / 4 && yy < y / 4 + 20;
                    v.put_pixel(
                        x,
                        yy,
                        if thumb {
                            Rgba([90, 90, 90, 255])
                        } else {
                            Rgba([250, 250, 250, 255])
                        },
                    );
                }
            }
            v
        };
        let mut s = Stitcher::new(at(0), 4);
        assert_eq!(s.push(at(40), Some(40)), Step::Moved(40));
        assert_eq!(s.push(at(80), Some(40)), Step::Moved(40));
        assert_eq!(s.finish(MAX_HEIGHT).height(), 80 + h);
    }

    #[test]
    fn prefers_the_expected_shift_in_repeated_content() {
        // rows repeat every 20: shifts of 30 and 50 (and 10, 70) match equally
        let p = RgbaImage::from_fn(16, 300, |x, y| {
            Rgba([((y % 20) * 12) as u8, x as u8, 7, 255])
        });
        let mut s = Stitcher::new(view(&p, 0, 100, 0, 0), 0);
        assert_eq!(s.push(view(&p, 50, 100, 0, 0), Some(48)), Step::Moved(50));
    }

    #[test]
    fn tells_backwards_and_lost() {
        let p = page(30, 400);
        let mut s = Stitcher::new(view(&p, 100, 100, 0, 0), 0);
        assert_eq!(
            s.push(view(&p, 60, 100, 0, 0), Some(40)),
            Step::Backwards(40)
        );
        // another page altogether
        let q = RgbaImage::from_fn(30, 100, |x, y| Rgba([(x * y) as u8, 9, (y * 7) as u8, 255]));
        assert_eq!(s.push(q, Some(40)), Step::Lost);
        assert_eq!(s.push(RgbaImage::new(31, 100), None), Step::Lost);
        // nothing was added
        assert_eq!(s.height(), 100);
    }

    #[test]
    fn previews_the_picture_so_far() {
        let p = page(40, 400);
        let mut s = Stitcher::new(view(&p, 0, 100, 0, 0), 0);
        s.push(view(&p, 60, 100, 0, 0), None);
        let full = view(&p, 0, 160, 0, 0);
        // not larger than the picture
        assert_eq!(s.preview(400, 4000).as_raw(), full.as_raw());
        // half size: every other pixel
        let half = s.preview(20, 4000);
        assert_eq!(half.dimensions(), (20, 80));
        assert_eq!(half.get_pixel(3, 70), full.get_pixel(7, 141));
        // the height limits too
        assert_eq!(s.preview(40, 16).dimensions(), (4, 16));
    }

    #[test]
    fn cuts_at_the_height_limit() {
        let p = page(10, 300);
        let mut s = Stitcher::new(view(&p, 0, 100, 0, 0), 0);
        s.push(view(&p, 50, 100, 0, 0), Some(50));
        assert_eq!(s.height(), 150);
        assert_eq!(s.finish(120).height(), 120);
    }

    #[test]
    fn plain_rows_alone_do_not_match() {
        let blank = RgbaImage::from_pixel(20, 80, Rgba([255, 255, 255, 255]));
        let mut lines = blank.clone();
        for x in 0..20 {
            lines.put_pixel(x, 40, Rgba([0, 0, 0, 255]));
        }
        let mut s = Stitcher::new(blank, 0);
        assert_eq!(s.push(lines, Some(10)), Step::Lost);
    }
}
