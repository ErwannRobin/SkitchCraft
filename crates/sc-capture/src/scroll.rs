//! Scrolling capture: one tall picture of an area whose content scrolls (a long web page, a chat, a document).
//!
//! The app picks the area; [`capture`] then scrolls it by itself, a part of its height at a time, and grabs it once it
//! is still, until nothing moves any more (the end), the picture reaches [`MAX_HEIGHT`], or the user says it is done.
//!
//! The user can also scroll by hand: from the start when this app may not send wheel events, when they move the
//! mouse (they took over), or when the content does not follow the wheel ([`Mode`]). Every grab is then matched, and
//! the capture ends when they say so. A grab that does not line up (scrolled back up, or too fast) adds nothing, and
//! the next ones are matched against the last grab that did, so scrolling back to where the picture ends goes on.
//!
//! [`Stitcher`] glues the grabs together (pure code, no system calls):
//! 1. between two grabs, the rows that did not change at the top and at the bottom are fixed bars (a header, a
//!    footer) and are left out of the matching, as are the columns that did not change (a sidebar, the margins);
//! 2. the other columns are cut in [`STRIPS`]; each row of each strip gets a hash; the shift that lines up the most
//!    hashes is how far the content moved. Plain ones (one colour) are not counted, they match anywhere. A strip that
//!    changes by itself (an animation) spoils only its own hashes;
//! 3. the grabs are joined in the middle of the rows they share: what floats over the content near the top or the
//!    bottom (a see-through header, a chat button) is in the picture once, not at every step.
//!
//! - macOS 12.3+: a ScreenCaptureKit stream grabs the area; CoreGraphics wheel events scroll it (Accessibility access).
//! - Elsewhere: [`crate::CaptureError::Unavailable`].

use std::sync::atomic::AtomicBool;
#[cfg(any(target_os = "macos", test))]
use std::time::Duration;

use image::{Rgba, RgbaImage};

/// The tallest picture a scrolling capture makes, in pixels.
pub const MAX_HEIGHT: u32 = 30_000;
/// A band of fixed rows (header or footer) is at most this part of the grab's height.
const MAX_BAND: f64 = 0.4;
/// Strips the moving columns are cut in for the matching.
const STRIPS: usize = 8;
/// Part of the overlapping cells (a row of a strip) with content that must match for a shift to be taken.
const MIN_MATCH: f64 = 0.65;
/// Shifts this close to the best one (part of the matching cells) are as good: the expected one is taken.
const AS_GOOD: f64 = 0.05;
/// Fewest rows with content that must match for a shift to be taken.
const MIN_ROWS: usize = 6;
/// Part of the cells with content that stayed the same for a grab that only changed in places (an animation).
const MIN_STILL: f64 = 0.6;

/// A scrolling capture.
#[derive(Debug)]
pub struct ScrollShot {
    pub image: RgbaImage,
    /// False when the picture reached [`MAX_HEIGHT`] before the end.
    pub complete: bool,
}

/// What a new grab did, compared with the one before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// The content moved up by this many pixels; the new rows were added.
    Moved(u32),
    /// Nothing moved (something may have changed in place).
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
    /// Fixed rows at the top and the bottom: the fewest seen at any move.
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
        let old = row_cells(&self.last, rows.clone(), &cols);
        let new = row_cells(&next, rows.clone(), &cols);
        let d = match best_shift(&old, &new, expected) {
            Some(d) => d,
            // plain rows only in common: nothing speaks against the expected shift
            None if expected.is_some_and(|e| same_shifted(&self.last, &next, &rows, &cols, e)) => {
                expected.unwrap_or_default() as usize
            }
            None => {
                return match best_shift(&new, &old, None) {
                    Some(d) => Step::Backwards(d as u32),
                    None if mostly_same(&self.last, &next, rows, self.ignore_right) => Step::Still,
                    None => Step::Lost,
                };
            }
        };
        let d = d as u32;
        self.bands = Some(match self.bands {
            Some((t, b)) => (t.min(top), b.min(bottom)),
            None => (top, bottom),
        });
        // both grabs show the rows `d + top..height - bottom` of the old one: they are joined in the middle
        let end = self.height - bottom;
        let seam = ((d + top + end) / 2).max(self.tail);
        if seam < d || seam > end {
            return Step::Lost;
        }
        let w = self.width as usize * 4;
        self.body
            .extend_from_slice(&self.last.as_raw()[self.tail as usize * w..seam as usize * w]);
        self.tail = seam - d;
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
/// [`MAX_BAND`] of the height. A bar ends at its last row with content: plain rows can be the content's.
fn fixed_bands(a: &RgbaImage, b: &RgbaImage, ignore_right: u32) -> (u32, u32) {
    let (w, h) = a.dimensions();
    let span = (w - ignore_right) as usize * 4;
    let stride = w as usize * 4;
    let row = |y: u32| {
        let s = y as usize * stride;
        s..s + span
    };
    // the length of the bar whose rows, from the edge of the grab, are `rows`
    let bar = |rows: &mut dyn Iterator<Item = u32>| {
        let mut len = 0;
        for (i, y) in rows.enumerate() {
            let r = &a.as_raw()[row(y)];
            if r != &b.as_raw()[row(y)] {
                break;
            }
            let pixels = r.as_chunks::<4>().0;
            if pixels.iter().any(|p| *p != pixels[0]) {
                len = i as u32 + 1;
            }
        }
        len
    };
    let max = (f64::from(h) * MAX_BAND) as u32;
    (bar(&mut (0..max)), bar(&mut (0..max).map(|i| h - 1 - i)))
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

/// The hashes of a row, one per strip; 0 for a plain one (one colour there).
type Cells = [u64; STRIPS];

/// The cells of `rows`: the column ranges cut in [`STRIPS`] of about the same width.
fn row_cells(img: &RgbaImage, rows: std::ops::Range<u32>, cols: &[(u32, u32)]) -> Vec<Cells> {
    let total: u32 = cols.iter().map(|(a, b)| b - a).sum();
    let per = total.div_ceil(STRIPS as u32).max(1);
    let mut strips: Vec<Vec<(usize, usize)>> = vec![Vec::new(); STRIPS];
    let mut at = 0;
    for &(mut x, end) in cols {
        while x < end {
            let n = (per - at % per).min(end - x);
            strips[(at / per) as usize].push((x as usize, (x + n) as usize));
            x += n;
            at += n;
        }
    }
    let stride = img.width() as usize * 4;
    let raw = img.as_raw();
    rows.map(|y| {
        let row = &raw[y as usize * stride..(y as usize + 1) * stride];
        let pixels = row.as_chunks::<4>().0;
        let mut cells = [0; STRIPS];
        for (cell, ranges) in cells.iter_mut().zip(&strips) {
            let Some(&(x, _)) = ranges.first() else {
                continue;
            };
            let first = pixels[x];
            let mut plain = true;
            // FNV-1a over the pixels
            let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
            for &(x0, x1) in ranges {
                for &p in &pixels[x0..x1] {
                    plain &= p == first;
                    hash = (hash ^ u64::from(u32::from_le_bytes(p))).wrapping_mul(0x0100_0000_01b3);
                }
            }
            if !plain {
                *cell = hash.max(1);
            }
        }
        cells
    })
    .collect()
}

/// How well `new[i]` matches `old[i + d]`: cells with content, cells that match, rows with a match.
fn score(old: &[Cells], new: &[Cells], d: usize) -> (usize, usize, usize) {
    let (mut cells, mut ok, mut rows) = (0, 0, 0);
    for (a, b) in old[d..].iter().zip(new) {
        let (mut c, mut o) = (0u32, 0u32);
        for (x, y) in a.iter().zip(b) {
            let content = (x | y) != 0;
            c += u32::from(content);
            o += u32::from(content && x == y);
        }
        cells += c as usize;
        ok += o as usize;
        rows += usize::from(o > 0);
    }
    (cells, ok, rows)
}

/// How far the content moved up from `old` to `new` (cells of the same rows), in rows. Among the shifts that match
/// about as well as the best one, the one nearest `expected`, else the one with the most matching cells. `None` when no
/// shift matches.
fn best_shift(old: &[Cells], new: &[Cells], expected: Option<u32>) -> Option<usize> {
    let n = old.len().min(new.len());
    let mut found: Vec<(usize, f64, usize)> = Vec::new(); // shift, part that matches, matching cells
    for d in 1..n {
        let (cells, ok, rows) = score(old, &new[..n - d], d);
        let part = ok as f64 / cells.max(1) as f64;
        if rows >= MIN_ROWS && part >= MIN_MATCH {
            found.push((d, part, ok));
        }
    }
    let best = found.iter().map(|f| f.1).fold(0.0, f64::max);
    let good = found.iter().filter(|f| f.1 >= best - AS_GOOD);
    match expected {
        Some(e) => good.min_by_key(|f| f.0.abs_diff(e as usize)),
        None => good.max_by_key(|f| f.2),
    }
    .map(|f| f.0)
}

/// True when the rows `d..` of `rows` in `a` and the first ones in `b` have the same pixels in the columns `cols`.
fn same_shifted(
    a: &RgbaImage,
    b: &RgbaImage,
    rows: &std::ops::Range<u32>,
    cols: &[(u32, u32)],
    d: u32,
) -> bool {
    let part = |img: &RgbaImage, y: u32, (x0, x1): (u32, u32)| {
        let row = y as usize * img.width() as usize;
        (row + x0 as usize) * 4..(row + x1 as usize) * 4
    };
    d > 0
        && d < rows.end - rows.start
        && (rows.start..rows.end - d).all(|y| {
            cols.iter()
                .all(|&c| a.as_raw()[part(a, y + d, c)] == b.as_raw()[part(b, y, c)])
        })
}

/// True when most cells with content are the same in both grabs, without a shift.
fn mostly_same(
    a: &RgbaImage,
    b: &RgbaImage,
    rows: std::ops::Range<u32>,
    ignore_right: u32,
) -> bool {
    let whole = [(0, a.width() - ignore_right)];
    let (cells, ok, rows) = score(
        &row_cells(a, rows.clone(), &whole),
        &row_cells(b, rows, &whole),
        0,
    );
    rows >= MIN_ROWS && ok as f64 >= MIN_STILL * cells as f64
}

/// Who scrolls the area.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// The app does.
    Auto,
    /// The user does: they moved the mouse, or the content does not follow the wheel.
    Manual,
    /// The user does, because this app may not send wheel events (macOS: no Accessibility access).
    Denied,
}

/// What the user is told while a capture runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Status {
    pub mode: Mode,
    /// The last grabs did not line up: the user should scroll back to where the picture ends, more slowly.
    pub lost: bool,
}

/// Called with the picture so far.
pub type Progress<'a> = &'a mut dyn FnMut(&Stitcher, Status);

/// The area on the screen, as the capture needs it.
#[cfg(any(target_os = "macos", test))]
pub(crate) trait Surface {
    /// The newest grab since the last call, if the area changed.
    fn frame(&mut self) -> Option<RgbaImage>;
    /// Turns the wheel over the area by this many points (positive: towards the end of the content).
    fn wheel(&mut self, points: f64);
    /// The user moved the mouse.
    fn taken_over(&mut self) -> bool;
    /// Time since the capture began.
    fn now(&self) -> Duration;
    fn pause(&mut self, d: Duration);
}

#[cfg(any(target_os = "macos", test))]
mod drive {
    use std::sync::atomic::Ordering;

    use super::*;

    /// Wait between two looks for a new grab.
    const POLL: Duration = Duration::from_millis(4);
    /// Longest wait for the first grab.
    const FIRST: Duration = Duration::from_secs(3);
    /// The content is still once no new grab came for this long.
    const QUIET: Duration = Duration::from_millis(100);
    /// Longest wait for the content to answer the wheel.
    const REPLY: Duration = Duration::from_millis(400);
    /// Longest wait for the content to be still (an animation never is).
    const SETTLE: Duration = Duration::from_millis(800);
    /// Part of the moving height scrolled at each step: the rest is in both grabs, for the matching.
    const STEP: f64 = 0.5;
    /// The same at the first step, when the fixed bars are not known yet.
    const FIRST_STEP: f64 = 0.25;
    /// Turns of the wheel in a row that move nothing before it is the end (a page may load more there).
    const STILL_ENDS: u32 = 2;
    /// Tries to find the picture's end again before the user is asked to scroll.
    const RETRIES: u32 = 3;
    /// Grabs in a row that do not line up before the user, who scrolls, is told so.
    const LOST_AFTER: u32 = 6;

    /// How the scrolling by itself ended.
    enum End {
        /// The end of the content, [`MAX_HEIGHT`], or Done.
        Finished,
        /// The user goes on by hand; true when the grabs no longer line up.
        ByHand(bool),
    }

    struct Capture<'a, S> {
        area: &'a mut S,
        stitcher: Stitcher,
        /// Pixels per point.
        scale: f64,
        done: &'a AtomicBool,
        cancel: &'a AtomicBool,
        progress: Progress<'a>,
    }

    /// The whole capture of `area`; `mode` is how it starts.
    pub(crate) fn run<S: Surface>(
        area: &mut S,
        mode: Mode,
        scale: f64,
        ignore_right: u32,
        done: &AtomicBool,
        cancel: &AtomicBool,
        progress: Progress<'_>,
    ) -> Result<Option<ScrollShot>, crate::CaptureError> {
        let first = loop {
            if cancel.load(Ordering::SeqCst) {
                return Ok(None);
            }
            if let Some(frame) = area.frame() {
                break frame;
            }
            if area.now() > FIRST {
                return Err(crate::CaptureError::Failed(
                    "no picture of the area arrived".into(),
                ));
            }
            area.pause(POLL);
        };
        let mut c = Capture {
            area,
            stitcher: Stitcher::new(first, ignore_right),
            scale,
            done,
            cancel,
            progress,
        };
        c.tell(mode, false);
        match mode {
            Mode::Auto => {
                if let End::ByHand(lost) = c.auto() {
                    c.tell(Mode::Manual, lost);
                    c.by_hand(Mode::Manual);
                }
            }
            Mode::Manual | Mode::Denied => c.by_hand(mode),
        }
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let complete = !c.full();
        Ok(Some(ScrollShot {
            image: c.stitcher.finish(MAX_HEIGHT),
            complete,
        }))
    }

    impl<S: Surface> Capture<'_, S> {
        fn tell(&mut self, mode: Mode, lost: bool) {
            (self.progress)(&self.stitcher, Status { mode, lost });
        }

        fn stopped(&self) -> bool {
            self.done.load(Ordering::SeqCst) || self.cancel.load(Ordering::SeqCst)
        }

        fn full(&self) -> bool {
            self.stitcher.height() >= MAX_HEIGHT
        }

        /// The newest grab once the content is still, `None` when nothing changed.
        fn settled(&mut self) -> Option<RgbaImage> {
            let start = self.area.now();
            let (mut newest, mut at) = (None, start);
            while !self.stopped() && !self.area.taken_over() {
                let now = self.area.now();
                if let Some(frame) = self.area.frame() {
                    (newest, at) = (Some(frame), now);
                }
                let wait = if newest.is_some() { QUIET } else { REPLY };
                if now - at >= wait || now - start >= SETTLE {
                    break;
                }
                self.area.pause(POLL);
            }
            newest
        }

        /// Matches the area as it is once still. `points`: how far it should have moved.
        fn look(&mut self, points: f64) -> Step {
            let expected = (points > 0.0).then(|| (points * self.scale).round() as u32);
            match self.settled() {
                Some(frame) => self.stitcher.push(frame, expected),
                None => Step::Still,
            }
        }

        /// Turns the wheel, then matches what came.
        fn step(&mut self, points: f64) -> Step {
            // a grab from before the wheel says nothing about it
            if let Some(frame) = self.area.frame() {
                self.stitcher.push(frame, None);
            }
            self.area.wheel(points);
            self.look(points)
        }

        /// Scrolls to the end of the content.
        fn auto(&mut self) -> End {
            let height = f64::from(self.stitcher.last.height()) / self.scale;
            let (mut moved, mut stills, mut misses) = (false, 0, 0);
            // the wheel's direction, turned around once if the content first moves the wrong way
            let mut way = 1.0;
            // made smaller when the content moves farther than asked
            let mut part = 1.0;
            loop {
                let points = match self.stitcher.bands() {
                    Some((top, bottom)) => {
                        (height - f64::from(top + bottom) / self.scale) * STEP * part
                    }
                    None => height * FIRST_STEP * part,
                }
                .max(8.0);
                let mut step = self.step(way * points);
                if step == Step::Still && !self.stopped() && !self.area.taken_over() {
                    // slow to answer
                    step = self.look(points);
                }
                // too far, or the content changed while it moved: back to where the picture ends
                while step == Step::Lost && misses < RETRIES {
                    if self.stopped() || self.area.taken_over() {
                        break;
                    }
                    misses += 1;
                    part *= 0.5;
                    step = self.step(-way * points);
                }
                if self.stopped() {
                    return End::Finished;
                }
                if let Step::Moved(_) = step {
                    (moved, stills, misses) = (true, 0, 0);
                    self.tell(Mode::Auto, false);
                }
                if self.full() {
                    return End::Finished;
                }
                if self.area.taken_over() {
                    return End::ByHand(false);
                }
                match step {
                    Step::Moved(_) => {}
                    Step::Lost => return End::ByHand(true),
                    // going back overshot a little: the next steps catch up
                    Step::Backwards(_) if misses > 0 => {}
                    Step::Backwards(_) if !moved && way > 0.0 => {
                        way = -1.0;
                        self.step(way * points);
                    }
                    Step::Backwards(_) => return End::ByHand(false),
                    // back where the picture ends
                    Step::Still if misses > 0 && stills == 0 => stills = 1,
                    Step::Still => {
                        stills += 1;
                        if stills >= STILL_ENDS {
                            // nothing ever moved: the wheel does not reach the content, or it does not scroll
                            return if moved {
                                End::Finished
                            } else {
                                End::ByHand(false)
                            };
                        }
                    }
                }
            }
        }

        /// The user scrolls until Done.
        fn by_hand(&mut self, mode: Mode) {
            let mut misses = 0;
            while !self.stopped() && !self.full() {
                let Some(frame) = self.area.frame() else {
                    self.area.pause(POLL);
                    continue;
                };
                match self.stitcher.push(frame, None) {
                    Step::Moved(_) => {
                        // also clears the lost hint
                        misses = 0;
                        self.tell(mode, false);
                    }
                    // scrolled back up, or nothing moved: wait for the content to come back where the picture ends
                    Step::Still | Step::Backwards(_) => {}
                    Step::Lost => {
                        misses += 1;
                        if misses == LOST_AFTER {
                            self.tell(mode, true);
                        }
                    }
                }
            }
        }
    }
}
#[cfg(any(target_os = "macos", test))]
pub(crate) use drive::run;

/// Captures `area` (desktop points) while it scrolls, by itself or by the user's hand ([`Mode`]), until its end,
/// `done` (the picture is returned), `cancel` (`Ok(None)`) or the height limit. `progress` is called with the picture
/// so far after each grab that added rows, and when what the user should know changes.
pub fn capture(
    area: crate::record::Rect,
    done: &AtomicBool,
    cancel: &AtomicBool,
    progress: Progress<'_>,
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
    use std::sync::atomic::Ordering;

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
                Rgba([10, (x % 5) as u8, 200, 255])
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

    #[test]
    fn what_floats_over_the_content_is_kept_once() {
        let p = page(40, 600);
        let (h, end) = (120, 480);
        // a see-through header (never the same rows twice) and a round button at the bottom right
        let at = |y: u32| {
            let mut v = view(&p, y, h, 0, 0);
            for (x, yy, px) in v.enumerate_pixels_mut() {
                if yy < 14 {
                    px.0[2] = 200;
                } else if x >= 30 && (h - 20..h - 5).contains(&yy) {
                    *px = Rgba([255, 0, 0, 255]);
                }
            }
            v
        };
        let mut s = Stitcher::new(at(0), 0);
        for y in (60..=end).step_by(60) {
            assert_eq!(s.push(at(y), Some(60)), Step::Moved(60));
        }
        let out = s.finish(MAX_HEIGHT);
        assert_eq!(out.height(), end + h);
        // the header of the first grab, the button of the last, the page between them
        for y in 14..end + h - 20 {
            for x in 0..40 {
                assert_eq!(out.get_pixel(x, y), p.get_pixel(x, y), "{x},{y}");
            }
        }
    }

    #[test]
    fn an_animation_beside_the_content_does_not_lose_it() {
        let p = page(80, 400);
        let at = |y: u32, t: u32| {
            let mut v = view(&p, y, 100, 0, 0);
            for (x, yy, px) in v.enumerate_pixels_mut() {
                if x >= 64 && (20..80).contains(&yy) {
                    *px = Rgba([(x * yy * (t + 3)) as u8, t as u8, 0, 255]);
                }
            }
            v
        };
        let mut s = Stitcher::new(at(0, 0), 0);
        assert_eq!(s.push(at(0, 1), Some(50)), Step::Still);
        assert_eq!(s.push(at(50, 2), Some(50)), Step::Moved(50));
        assert_eq!(s.push(at(50, 3), Some(50)), Step::Still);
    }

    #[test]
    fn a_plain_gap_takes_the_expected_shift() {
        // two lines of text 300 rows apart
        let p = RgbaImage::from_fn(20, 500, |x, y| {
            let ink = (y < 10 || (310..320).contains(&y)) && (x + y) % 3 == 0;
            Rgba([if ink { 0 } else { 255 }; 4])
        });
        let mut s = Stitcher::new(view(&p, 0, 100, 0, 0), 0);
        for (y, step) in [(50, 50), (100, 50)] {
            // the text leaves the top: only the expected shift is left to go by
            let got = s.push(view(&p, y, 100, 0, 0), Some(step));
            assert!(matches!(got, Step::Moved(50) | Step::Still), "{got:?}");
        }
    }

    /// An app that scrolls a page, on a clock of its own.
    struct Fake {
        page: RgbaImage,
        view: u32,
        head: u32,
        /// Where the content is, and where it goes.
        at: f64,
        to: f64,
        /// Rows moved per millisecond towards `to` (smooth scrolling); infinite: at once.
        speed: f64,
        /// Time before the content answers the wheel.
        lag: Duration,
        /// What the wheel is multiplied by.
        gain: f64,
        moves_at: Duration,
        clock: Duration,
        shown: Option<u32>,
        /// The user moves the mouse then.
        taken_at: Option<Duration>,
        wheels: u32,
    }

    impl Fake {
        fn new(height: u32) -> Self {
            Self {
                page: page(40, height),
                view: 200,
                head: 0,
                at: 0.0,
                to: 0.0,
                speed: f64::INFINITY,
                lag: Duration::ZERO,
                gain: 1.0,
                moves_at: Duration::ZERO,
                clock: Duration::ZERO,
                shown: None,
                taken_at: None,
                wheels: 0,
            }
        }
    }

    impl Surface for Fake {
        fn frame(&mut self) -> Option<RgbaImage> {
            let at = self.at.round() as u32;
            (self.shown != Some(at)).then(|| {
                self.shown = Some(at);
                view(&self.page, at, self.view, self.head, 0)
            })
        }
        fn wheel(&mut self, points: f64) {
            self.wheels += 1;
            let end = f64::from(self.page.height() - self.view);
            self.to = (self.to + points * self.gain).clamp(0.0, end);
            self.moves_at = self.clock + self.lag;
        }
        fn taken_over(&mut self) -> bool {
            self.taken_at.is_some_and(|t| self.clock >= t)
        }
        fn now(&self) -> Duration {
            self.clock
        }
        fn pause(&mut self, d: Duration) {
            self.clock += d;
            if self.clock >= self.moves_at {
                let by = self.speed * d.as_secs_f64() * 1000.0;
                self.at += (self.to - self.at).clamp(-by, by);
            }
            assert!(self.clock < Duration::from_secs(120), "never ends");
        }
    }

    /// Runs a capture of `app`; `done` once the user has scrolled by hand for long enough.
    fn shoot(app: &mut Fake, mode: Mode) -> (Option<ScrollShot>, Vec<Status>) {
        let (done, cancel) = (AtomicBool::new(false), AtomicBool::new(false));
        let mut told = Vec::new();
        let shot = run(
            app,
            mode,
            1.0,
            0,
            &done,
            &cancel,
            &mut |_: &Stitcher, s: Status| {
                if s.mode != Mode::Auto {
                    done.store(true, Ordering::SeqCst);
                }
                told.push(s);
            },
        )
        .unwrap();
        (shot, told)
    }

    /// The capture went to the end by itself and is the page.
    fn assert_whole(mut app: Fake) {
        let (shot, told) = shoot(&mut app, Mode::Auto);
        let shot = shot.unwrap();
        assert!(
            told.iter().all(|s| s.mode == Mode::Auto && !s.lost),
            "{told:?}"
        );
        assert!(shot.complete);
        let whole = view(&app.page, 0, app.page.height(), app.head, 0);
        assert_eq!(shot.image.dimensions(), whole.dimensions());
        assert!(shot.image == whole);
    }

    #[test]
    fn scrolls_by_itself_to_the_end() {
        assert_whole(Fake::new(1530));
    }

    #[test]
    fn scrolls_by_itself_under_a_fixed_header() {
        assert_whole(Fake {
            head: 60,
            ..Fake::new(1530)
        });
    }

    #[test]
    fn waits_for_smooth_scrolling() {
        assert_whole(Fake {
            speed: 0.4,
            ..Fake::new(1530)
        });
    }

    #[test]
    fn waits_for_an_app_slow_to_answer() {
        assert_whole(Fake {
            lag: Duration::from_millis(600),
            ..Fake::new(1530)
        });
    }

    #[test]
    fn takes_smaller_steps_when_the_app_scrolls_too_far() {
        assert_whole(Fake {
            gain: 5.0,
            ..Fake::new(3000)
        });
    }

    #[test]
    fn turns_around_a_wheel_that_goes_the_other_way() {
        let mut app = Fake {
            gain: -1.0,
            at: 300.0,
            to: 300.0,
            ..Fake::new(1530)
        };
        let (shot, _) = shoot(&mut app, Mode::Auto);
        assert_eq!(shot.unwrap().image.height(), 1230);
    }

    #[test]
    fn hands_over_to_the_user() {
        // the mouse moved
        let mut app = Fake {
            taken_at: Some(Duration::from_millis(600)),
            ..Fake::new(5000)
        };
        let (shot, told) = shoot(&mut app, Mode::Auto);
        assert_eq!(told.last().unwrap().mode, Mode::Manual);
        let height = shot.unwrap().image.height();
        assert!(height > 200 && height < 5000, "{height}");
        // nothing follows the wheel
        let mut app = Fake {
            gain: 0.0,
            ..Fake::new(1000)
        };
        let (shot, told) = shoot(&mut app, Mode::Auto);
        assert_eq!(told.last().unwrap().mode, Mode::Manual);
        assert_eq!(shot.unwrap().image.height(), 200);
        // not allowed: the wheel is never touched
        let mut app = Fake::new(1000);
        let (_, told) = shoot(&mut app, Mode::Denied);
        assert_eq!((told[0].mode, app.wheels), (Mode::Denied, 0));
    }

    #[test]
    fn stops_at_the_height_limit_by_itself() {
        let mut app = Fake::new(MAX_HEIGHT + 2000);
        app.view = 1000;
        let (shot, _) = shoot(&mut app, Mode::Auto);
        let shot = shot.unwrap();
        assert!(!shot.complete);
        assert_eq!(shot.image.height(), MAX_HEIGHT);
    }
}
