//! The backdrop: the picture set on a larger background (a colour or a gradient), with rounded corners and a drop
//! shadow. It is a property of the document, applied last: after the annotations are drawn and the crop is cut.
//!
//! Every length is a share of the picture's shorter side, so a Retina capture and the same picture at 1x look the
//! same. The geometry ([`Backdrop::geometry`]) is mirrored by `app/src/backdrop/backdrop.ts`; both sides are checked
//! against `tests/fixtures/backdrop_geometry.json`. The screen shows the same thing with CSS: the background is a
//! `linear-gradient`, the shadow a `box-shadow` (Gaussian of sigma = blur / 2, drawn only outside the picture's
//! rounded box), the corners a rounded `clip-path`.
//!
//! The corners and the shadow are the picture's. When annotations reach past the picture, the raster is larger than
//! the picture ([`PictureBox`]): what they drew outside it lies on the backdrop, and the padding goes around it all.

use serde::{Deserialize, Serialize};

use crate::{AnnotateError, Color};

/// Largest padding and corner radius, in percent of the picture's shorter side.
pub const MAX_BACKDROP_PERCENT: f64 = 50.0;

/// What fills the backdrop.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BackdropFill {
    /// One colour (its alpha is kept: a transparent backdrop leaves only the shadow and the corners).
    Color {
        /// The colour.
        color: Color,
    },
    /// A linear gradient, as CSS `linear-gradient(<angle>deg, from, to)`: 0 runs to the top, 90 to the right.
    Gradient {
        /// Colour where the gradient starts.
        from: Color,
        /// Colour where it ends.
        to: Color,
        /// Direction in degrees, clockwise from "to the top".
        #[serde(default)]
        angle: f64,
    },
}

/// The backdrop of a document. `padding` and `radius` are percents of the picture's shorter side (0..=50), `shadow`
/// is a strength from 0 (none) to 100.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Backdrop {
    /// The background.
    pub fill: BackdropFill,
    /// Space around the picture, the same on the four sides.
    #[serde(default)]
    pub padding: f64,
    /// Corner radius of the picture.
    #[serde(default)]
    pub radius: f64,
    /// Strength of the drop shadow.
    #[serde(default)]
    pub shadow: f64,
}

/// A backdrop in pixels, for a picture of a given size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackdropGeometry {
    /// Padding on each side, whole pixels.
    pub pad: u32,
    /// Corner radius of the picture.
    pub radius: f64,
    /// Blur of the shadow as CSS `box-shadow` counts it (the Gaussian's sigma is half of it).
    pub shadow_blur: f64,
    /// How far the shadow is moved down.
    pub shadow_offset_y: f64,
    /// Opacity of the shadow (black), 0..=1.
    pub shadow_opacity: f64,
    /// Width of the result: the picture and the padding on both sides.
    pub width: u32,
    /// Height of the result.
    pub height: u32,
}

fn clamped(v: f64, max: f64) -> f64 {
    if v.is_finite() {
        v.clamp(0.0, max)
    } else {
        0.0
    }
}

impl Backdrop {
    /// The backdrop in pixels around a picture of `width` x `height`.
    ///
    /// With `side` the shorter side of the picture: padding = round(padding % of side); radius = radius % of side;
    /// for a shadow strength `s` in 0..=1, blur = 0.12 s side, offset = 0.04 s side (down), opacity = 0.2 + 0.4 s.
    pub fn geometry(&self, width: u32, height: u32) -> BackdropGeometry {
        let side = f64::from(width.min(height));
        let pad = (clamped(self.padding, MAX_BACKDROP_PERCENT) / 100.0 * side).round() as u32;
        let radius = clamped(self.radius, MAX_BACKDROP_PERCENT) / 100.0 * side;
        let s = clamped(self.shadow, 100.0) / 100.0;
        BackdropGeometry {
            pad,
            radius,
            shadow_blur: 0.12 * s * side,
            shadow_offset_y: 0.04 * s * side,
            shadow_opacity: if s > 0.0 { 0.2 + 0.4 * s } else { 0.0 },
            width: width.saturating_add(pad.saturating_mul(2)),
            height: height.saturating_add(pad.saturating_mul(2)),
        }
    }
}

/// Where the picture is in the raster handed to the backdrop. It is the whole raster, but when annotations reach
/// past the picture: the canvas was then grown with transparent margins to hold them, and the picture is a rectangle
/// inside it. The corners and the shadow belong to that rectangle; what is drawn outside it lies on the backdrop.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PictureBox {
    /// Left edge of the picture in the raster.
    pub x: u32,
    /// Top edge of the picture in the raster.
    pub y: u32,
    /// Width of the picture.
    pub width: u32,
    /// Height of the picture.
    pub height: u32,
}

impl PictureBox {
    /// The picture is the whole raster of `width` x `height`.
    pub fn whole(width: u32, height: u32) -> Self {
        PictureBox {
            x: 0,
            y: 0,
            width,
            height,
        }
    }

    /// The box cut to a raster of `width` x `height`; the whole raster when nothing of it is left.
    fn within(self, width: u32, height: u32) -> Self {
        let (x, y) = (self.x.min(width), self.y.min(height));
        let (w, h) = (self.width.min(width - x), self.height.min(height - y));
        if w == 0 || h == 0 {
            Self::whole(width, height)
        } else {
            PictureBox {
                x,
                y,
                width: w,
                height: h,
            }
        }
    }
}

/// A backdrop around a raster: its lengths, the size of the result and where the picture is in it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackdropLayout {
    /// The backdrop in pixels, from the picture's own size (its `width` and `height` are the picture and its
    /// padding: the result only when the raster is the picture).
    pub geometry: BackdropGeometry,
    /// The picture's rectangle in the result.
    pub picture: PictureBox,
    /// Width of the result: the raster and the padding on both sides.
    pub width: u32,
    /// Height of the result.
    pub height: u32,
}

impl Backdrop {
    /// The backdrop around a raster of `width` x `height` whose picture is `picture`. Every length comes from the
    /// picture's size, not from the raster's: annotations that reach past the picture do not change the look.
    pub fn layout(&self, width: u32, height: u32, picture: PictureBox) -> BackdropLayout {
        let b = picture.within(width, height);
        let geometry = self.geometry(b.width, b.height);
        let pad = geometry.pad;
        BackdropLayout {
            geometry,
            picture: PictureBox {
                x: b.x.saturating_add(pad),
                y: b.y.saturating_add(pad),
                ..b
            },
            width: width.saturating_add(pad.saturating_mul(2)),
            height: height.saturating_add(pad.saturating_mul(2)),
        }
    }
}

/// How much of the pixel whose centre is `(px, py)` lies in the rounded rectangle `(x0, y0)..(x1, y1)`, 0..=1.
fn coverage(px: f64, py: f64, x0: f64, y0: f64, x1: f64, y1: f64, r: f64) -> f64 {
    let (hw, hh) = ((x1 - x0) / 2.0, (y1 - y0) / 2.0);
    let r = r.min(hw).min(hh).max(0.0);
    let qx = (px - (x0 + hw)).abs() - (hw - r);
    let qy = (py - (y0 + hh)).abs() - (hh - r);
    let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    let d = outside + qx.max(qy).min(0.0) - r;
    (0.5 - d).clamp(0.0, 1.0)
}

/// Sizes of the three box blurs that stand for a Gaussian of deviation `sigma` (odd widths).
fn box_sizes(sigma: f64) -> [usize; 3] {
    let n = 3.0;
    let ideal = (12.0 * sigma * sigma / n + 1.0).sqrt();
    let mut lower = ideal.floor() as i64;
    if lower % 2 == 0 {
        lower -= 1;
    }
    let lower = lower.max(1);
    let upper = lower + 2;
    let l = lower as f64;
    let m = ((12.0 * sigma * sigma - n * l * l - 4.0 * n * l - 3.0 * n) / (-4.0 * l - 4.0)).round();
    let size = |i: usize| (if (i as f64) < m { lower } else { upper }) as usize;
    [size(0), size(1), size(2)]
}

/// One box blur of radius `r` along the rows (`horizontal`) or the columns; outside the buffer counts as zero.
fn box_blur(src: &[u16], dst: &mut [u16], w: usize, h: usize, r: usize, horizontal: bool) {
    let n = (2 * r + 1) as u64;
    if horizontal {
        for y in 0..h {
            let row = &src[y * w..(y + 1) * w];
            let out = &mut dst[y * w..(y + 1) * w];
            let mut sum: u64 = row.iter().take(r).map(|&v| u64::from(v)).sum();
            for x in 0..w {
                if x + r < w {
                    sum += u64::from(row[x + r]);
                }
                if x > r {
                    sum -= u64::from(row[x - r - 1]);
                }
                out[x] = ((sum + n / 2) / n) as u16;
            }
        }
    } else {
        let mut sums = vec![0u64; w];
        for y in 0..r.min(h) {
            for (s, &v) in sums.iter_mut().zip(&src[y * w..(y + 1) * w]) {
                *s += u64::from(v);
            }
        }
        for y in 0..h {
            if y + r < h {
                for (s, &v) in sums.iter_mut().zip(&src[(y + r) * w..(y + r + 1) * w]) {
                    *s += u64::from(v);
                }
            }
            if y > r {
                for (s, &v) in sums.iter_mut().zip(&src[(y - r - 1) * w..(y - r) * w]) {
                    *s -= u64::from(v);
                }
            }
            for (o, &s) in dst[y * w..(y + 1) * w].iter_mut().zip(&sums) {
                *o = ((s + n / 2) / n) as u16;
            }
        }
    }
}

fn buffer<T: Clone + Default>(len: usize, w: u32, h: u32) -> Result<Vec<T>, AnnotateError> {
    let mut v = Vec::new();
    v.try_reserve_exact(len)
        .map_err(|_| AnnotateError::Canvas(w, h))?;
    v.resize(len, T::default());
    Ok(v)
}

/// Most cells of one of the two blur buffers of the shadow (2 bytes a cell: 8 MiB each). The shadow is blurred in
/// strips of rows, without the columns between the two ends of the box (the mask is the same in all of them), and at
/// a reduced resolution when its blur is wide, so its memory does not grow with the picture. A buffer is then at most
/// about (shorter side + 6 reaches) x (`SHADOW_STRIP` + 2 reaches) cells, with a reach under 100 cells: within the
/// budget for every picture whose shorter side is at most 16384 px, so for every picture the app opens (2^28 px).
const SHADOW_BUDGET: usize = 4 << 20;
/// Fewest rows of a strip (it wins over the budget: a strip of one row would blur its whole margin again for every
/// row). A strip has as many rows as the budget allows: a small picture is blurred in one go.
const SHADOW_STRIP: usize = 16;
/// The resolution is reduced only while the blur stays this wide (deviation, in cells): the shadow then has no
/// detail a cell could lose.
const SHADOW_MIN_SIGMA: f64 = 16.0;

/// The blurred shadow of the picture's rounded box, computed strip by strip as the rows of the result are drawn
/// (top to bottom). A cell of the mask is `k` x `k` pixels of the result.
struct Shadow {
    k: usize,
    radii: [usize; 3],
    reach: usize,
    /// The rounded box in cells: left, top, right, bottom, radius.
    rect: [f64; 5],
    /// Cell of the first column and row of the mask, and its size: the box and the reach of the blur around it.
    x: i64,
    y: i64,
    /// Columns the buffer holds. Between the two ends of the box (further from its corners than twice the blur's
    /// reach) every column of the mask is the same: the buffer keeps the `left` first columns, leaves out the `gap`
    /// next ones (they are the column `left - 1`), and keeps the rest. A very wide picture costs no more than a narrow one.
    cols: usize,
    left: usize,
    gap: usize,
    rows: usize,
    /// Rows a strip answers for.
    strip: usize,
    /// Rows the buffer holds, and those of them that are exact (far enough from the buffer's cut edges).
    held: (usize, usize),
    exact: (usize, usize),
    /// Opacity of the shadow before `shadow_opacity`, 0..=65535.
    mask: Vec<u16>,
    other: Vec<u16>,
}

impl Shadow {
    /// The shadow of the box `x0..x1` x `y0..y1` (pixels of the result) at `k` pixels a cell, nothing computed yet.
    fn plan(sigma: f64, radius: f64, (x0, y0, x1, y1): (f64, f64, f64, f64), k: usize) -> Self {
        let f = k as f64;
        let sigma = sigma / f;
        let radii = if sigma >= 0.5 {
            box_sizes(sigma).map(|s| (s - 1) / 2)
        } else {
            [0; 3]
        };
        let reach = radii.iter().sum::<usize>() + 1;
        let rect = [x0 / f, y0 / f, x1 / f, y1 / f, radius / f];
        let (x, y) = (
            rect[0].floor() as i64 - reach as i64,
            rect[1].floor() as i64 - reach as i64,
        );
        let wide = (rect[2].ceil() as i64 + reach as i64 - x) as usize;
        let rows = (rect[3].ceil() as i64 + reach as i64 - y) as usize;
        // `coverage` does not depend on the column where its centre is at least one cell inside the straight part of
        // the box's top and bottom edges. A blur moves that limit by its radius, so 2 x reach of those columns on
        // each side keep every column held exact, whatever lies across the gap.
        let corner = rect[4].min((rect[2] - rect[0]) / 2.0).max(0.0);
        let first = (rect[0] + corner + 0.5 - x as f64).ceil() as i64;
        let last = (rect[2] - corner - 1.5 - x as f64).floor() as i64;
        let (left, until) = (first + 2 * reach as i64 + 1, last - 2 * reach as i64);
        let (left, gap) = if first >= 0 && until > left {
            (left as usize, (until - left) as usize)
        } else {
            (wide, 0)
        };
        let cols = wide - gap;
        let strip = (SHADOW_BUDGET / cols.max(1))
            .saturating_sub(2 * reach)
            .max(SHADOW_STRIP);
        Shadow {
            k,
            radii,
            reach,
            rect,
            x,
            y,
            cols,
            left,
            gap,
            rows,
            strip,
            held: (0, 0),
            exact: (0, 0),
            mask: Vec::new(),
            other: Vec::new(),
        }
    }

    /// Cells of one blur buffer.
    fn cells(&self) -> usize {
        self.cols
            .saturating_mul(self.rows.min(self.strip + 2 * self.reach))
    }

    /// The shadow of the picture's box `b` (in the result), at the finest resolution whose buffers fit the budget.
    fn build(g: &BackdropGeometry, b: PictureBox) -> Result<Option<Self>, AnnotateError> {
        if g.shadow_opacity <= 0.0 {
            return Ok(None);
        }
        let sigma = g.shadow_blur / 2.0;
        let (x0, y0) = (f64::from(b.x), f64::from(b.y) + g.shadow_offset_y);
        let rect = (x0, y0, x0 + f64::from(b.width), y0 + f64::from(b.height));
        let coarsest = ((sigma / SHADOW_MIN_SIGMA).floor() as usize).max(1);
        let mut shadow = Self::plan(sigma, g.radius, rect, 1);
        while shadow.k < coarsest && shadow.cells() > SHADOW_BUDGET {
            shadow = Self::plan(sigma, g.radius, rect, shadow.k + 1);
        }
        let len = shadow.cells();
        shadow.mask = buffer(len, g.width, g.height)?;
        if shadow.radii.iter().any(|&r| r > 0) {
            shadow.other = buffer(len, g.width, g.height)?;
        }
        Ok(Some(shadow))
    }

    /// Blurs the strip that starts at `row`. The buffer also holds the rows within the blur's reach above and below:
    /// they feed the blur, and a row that close to a cut edge of the buffer is not exact (outside the mask itself
    /// everything is zero, so its own edges cut nothing).
    fn fill(&mut self, row: usize) {
        let (w, reach) = (self.cols, self.reach);
        let end = (row + self.strip).min(self.rows);
        let (lo, hi) = (row.saturating_sub(reach), (end + reach).min(self.rows));
        let h = hi - lo;
        let [x0, y0, x1, y1, r] = self.rect;
        for j in 0..h {
            let py = (self.y + (lo + j) as i64) as f64 + 0.5;
            for i in 0..w {
                let col = if i < self.left { i } else { i + self.gap };
                let px = (self.x + col as i64) as f64 + 0.5;
                self.mask[j * w + i] =
                    (coverage(px, py, x0, y0, x1, y1, r) * 65535.0).round() as u16;
            }
        }
        if !self.other.is_empty() {
            for &r in &self.radii {
                box_blur(&self.mask, &mut self.other, w, h, r, true);
                box_blur(&self.other, &mut self.mask, w, h, r, false);
            }
        }
        self.held = (lo, hi);
        self.exact = (row, end);
    }

    /// The mask at the cell `(i, j)`, 0..=1; zero outside the mask. `j` must be in the strip held.
    fn cell(&self, i: i64, j: i64) -> f64 {
        if i < 0 || j < 0 || i as usize >= self.cols + self.gap || j as usize >= self.rows {
            return 0.0;
        }
        // the column of the buffer: those left out are all the last one before the gap
        let i = match i as usize {
            i if i < self.left => i,
            i if i < self.left + self.gap => self.left - 1,
            i => i - self.gap,
        };
        f64::from(self.mask[(j as usize - self.held.0) * self.cols + i]) / 65535.0
    }

    /// Makes the rows `from..=to` of the mask exact in the buffer (those inside the mask).
    fn hold(&mut self, from: i64, to: i64) {
        let last = self.rows as i64 - 1;
        let (from, to) = (from.clamp(0, last) as usize, to.clamp(0, last) as usize);
        if from < self.exact.0 || to >= self.exact.1 {
            self.fill(from);
        }
    }

    /// Opacity of the shadow at pixel `(x, y)` of the result, 0..=1 (before `shadow_opacity`).
    fn at(&mut self, x: u32, y: u32) -> f64 {
        if self.k == 1 {
            let (i, j) = (i64::from(x) - self.x, i64::from(y) - self.y);
            if i < 0 || j < 0 || i as usize >= self.cols + self.gap || j as usize >= self.rows {
                return 0.0;
            }
            self.hold(j, j);
            return self.cell(i, j);
        }
        // between the centres of the four cells around the pixel's centre
        let f = self.k as f64;
        let u = (f64::from(x) + 0.5) / f - self.x as f64 - 0.5;
        let v = (f64::from(y) + 0.5) / f - self.y as f64 - 0.5;
        let (i, j) = (u.floor() as i64, v.floor() as i64);
        if i < -1 || j < -1 || i >= (self.cols + self.gap) as i64 || j >= self.rows as i64 {
            return 0.0;
        }
        self.hold(j, j + 1);
        let (fx, fy) = (u - i as f64, v - j as f64);
        let top = self.cell(i, j) * (1.0 - fx) + self.cell(i + 1, j) * fx;
        let bottom = self.cell(i, j + 1) * (1.0 - fx) + self.cell(i + 1, j + 1) * fx;
        top * (1.0 - fy) + bottom * fy
    }
}

/// Straight-alpha colour with every channel in 0..=1.
type Rgba = [f64; 4];

fn rgba(c: Color) -> Rgba {
    [
        f64::from(c.r) / 255.0,
        f64::from(c.g) / 255.0,
        f64::from(c.b) / 255.0,
        f64::from(c.a) / 255.0,
    ]
}

/// `top` (straight alpha) drawn over `under`.
fn over(top: Rgba, under: Rgba) -> Rgba {
    let a = top[3] + under[3] * (1.0 - top[3]);
    if a <= 0.0 {
        return [0.0; 4];
    }
    let mix = |i: usize| (top[i] * top[3] + under[i] * under[3] * (1.0 - top[3])) / a;
    [mix(0), mix(1), mix(2), a]
}

fn bytes(c: Rgba) -> [u8; 4] {
    c.map(|v| (v * 255.0).round().clamp(0.0, 255.0) as u8)
}

/// The colour of the background at the pixel `(x, y)` of a result of `w` x `h`.
struct Fill {
    fill: BackdropFill,
    w: f64,
    h: f64,
    /// Unit direction of the gradient and its length (CSS: the box's corners project onto its ends).
    dir: (f64, f64),
    len: f64,
}

impl Fill {
    fn new(fill: BackdropFill, w: u32, h: u32) -> Self {
        let (w, h) = (f64::from(w), f64::from(h));
        let angle = match fill {
            BackdropFill::Gradient { angle, .. } if angle.is_finite() => angle.to_radians(),
            _ => 0.0,
        };
        let dir = (angle.sin(), -angle.cos());
        Fill {
            fill,
            w,
            h,
            dir,
            len: (w * dir.0).abs() + (h * dir.1).abs(),
        }
    }

    fn at(&self, x: u32, y: u32) -> Rgba {
        match self.fill {
            BackdropFill::Color { color } => rgba(color),
            BackdropFill::Gradient { from, to, .. } => {
                let (px, py) = (f64::from(x) + 0.5, f64::from(y) + 0.5);
                let t = if self.len > 0.0 {
                    (((px - self.w / 2.0) * self.dir.0 + (py - self.h / 2.0) * self.dir.1)
                        / self.len
                        + 0.5)
                        .clamp(0.0, 1.0)
                } else {
                    0.0
                };
                // as CSS: the colours are mixed with their alpha applied
                let (a, b) = (rgba(from), rgba(to));
                let alpha = a[3] + (b[3] - a[3]) * t;
                if alpha <= 0.0 {
                    return [0.0; 4];
                }
                let mix = |i: usize| (a[i] * a[3] + (b[i] * b[3] - a[i] * a[3]) * t) / alpha;
                [mix(0), mix(1), mix(2), alpha]
            }
        }
    }
}

fn check(width: u32, height: u32, pixels: &[u8]) -> Result<(), AnnotateError> {
    let expected = width as usize * height as usize * 4;
    if pixels.len() != expected || width == 0 || height == 0 {
        return Err(AnnotateError::BadBuffer {
            width,
            height,
            expected,
            actual: pixels.len(),
        });
    }
    Ok(())
}

/// Draws the result of `lay.width` x `lay.height`: the background, the shadow of the picture's box, and `raster`
/// (when given, a `width` x `height` RGBA buffer) moved by the padding. Inside the picture's box the raster is cut to
/// the rounded corners; outside it (a canvas grown by annotations) it is drawn as it is, over the backdrop.
fn compose(
    backdrop: &Backdrop,
    lay: &BackdropLayout,
    width: u32,
    height: u32,
    raster: Option<&[u8]>,
) -> Result<Vec<u8>, AnnotateError> {
    let g = &lay.geometry;
    let (ow, oh) = (lay.width as usize, lay.height as usize);
    let len = ow
        .checked_mul(oh)
        .and_then(|n| n.checked_mul(4))
        .ok_or(AnnotateError::Canvas(lay.width, lay.height))?;
    let mut out: Vec<u8> = buffer(len, lay.width, lay.height)?;
    let b = lay.picture;
    let mut shadow = Shadow::build(g, b)?;
    let fill = Fill::new(backdrop.fill, lay.width, lay.height);
    let solid = match backdrop.fill {
        BackdropFill::Color { color } => Some(bytes(rgba(color))),
        BackdropFill::Gradient { .. } => None,
    };
    let pad = g.pad;
    let (x0, y0) = (f64::from(b.x), f64::from(b.y));
    let (x1, y1) = (x0 + f64::from(b.width), y0 + f64::from(b.height));
    // inside this inset of the picture's box every pixel is fully covered: the corners are not looked at
    let inset = g.radius.min(f64::from(b.width.min(b.height)) / 2.0).ceil() as u32 + 1;
    for y in 0..lay.height {
        let in_rows = y >= pad && y < pad + height;
        let box_rows = y >= b.y && y < b.y + b.height;
        let row = &mut out[y as usize * ow * 4..(y as usize + 1) * ow * 4];
        for x in 0..lay.width {
            let o = &mut row[x as usize * 4..x as usize * 4 + 4];
            let in_box = box_rows && x >= b.x && x < b.x + b.width;
            // how much of the pixel the picture's rounded box covers (the shadow shows in the rest)
            let cov = if !in_box {
                0.0
            } else if (x - b.x >= inset && b.x + b.width - x > inset)
                || (y - b.y >= inset && b.y + b.height - y > inset)
            {
                1.0
            } else {
                coverage(
                    f64::from(x) + 0.5,
                    f64::from(y) + 0.5,
                    x0,
                    y0,
                    x1,
                    y1,
                    g.radius,
                )
            };
            // how much of the raster's pixel shows: the corners cut the picture's box, nothing cuts what annotations
            // drew outside it
            let show = if in_box { cov } else { 1.0 };
            let src = raster
                .filter(|_| in_rows && x >= pad && x < pad + width)
                .map(|p| {
                    let i = ((y - pad) as usize * width as usize + (x - pad) as usize) * 4;
                    [p[i], p[i + 1], p[i + 2], p[i + 3]]
                });
            // the raster's own pixel, untouched, wherever it hides everything under it
            if let Some(s) = src
                && show >= 1.0
                && s[3] == 255
            {
                o.copy_from_slice(&s);
                continue;
            }
            let shade = match shadow.as_mut() {
                Some(s) if cov < 1.0 => s.at(x, y) * g.shadow_opacity * (1.0 - cov),
                _ => 0.0,
            };
            if shade <= 0.0
                && src.is_none_or(|s| s[3] == 0 || show <= 0.0)
                && let Some(c) = solid
            {
                o.copy_from_slice(&c);
                continue;
            }
            let mut c = fill.at(x, y);
            if shade > 0.0 {
                c = over([0.0, 0.0, 0.0, shade], c);
            }
            if let Some(s) = src
                && show > 0.0
                && s[3] > 0
            {
                let mut top = rgba(Color {
                    r: s[0],
                    g: s[1],
                    b: s[2],
                    a: s[3],
                });
                top[3] *= show;
                c = over(top, c);
            }
            o.copy_from_slice(&bytes(c));
        }
    }
    Ok(out)
}

/// The picture (`width` x `height`, RGBA, straight alpha) on its backdrop: the new size and pixels. Pixels of the
/// picture away from its rounded corners are copied as they are.
pub fn apply_backdrop(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
    pixels: &[u8],
) -> Result<(u32, u32, Vec<u8>), AnnotateError> {
    apply_backdrop_around(
        backdrop,
        width,
        height,
        pixels,
        PictureBox::whole(width, height),
    )
}

/// [`apply_backdrop`] for a raster whose picture is only the rectangle `picture` (a canvas grown by annotations):
/// the corners and the shadow are those of that rectangle, and what the raster holds outside it is drawn over the
/// backdrop, uncut. The padding goes around the whole raster.
pub fn apply_backdrop_around(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
    pixels: &[u8],
    picture: PictureBox,
) -> Result<(u32, u32, Vec<u8>), AnnotateError> {
    check(width, height, pixels)?;
    let lay = backdrop.layout(width, height, picture);
    Ok((
        lay.width,
        lay.height,
        compose(backdrop, &lay, width, height, Some(pixels))?,
    ))
}

/// The backdrop without the picture (background and shadow), for a picture of `width` x `height`: its size and
/// pixels. A layered export puts the picture, cut by [`round_corners`], over it at `(pad, pad)`.
pub fn backdrop_layer(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
) -> Result<(u32, u32, Vec<u8>), AnnotateError> {
    backdrop_layer_around(backdrop, width, height, PictureBox::whole(width, height))
}

/// [`backdrop_layer`] for a raster whose picture is only the rectangle `picture` (see [`apply_backdrop_around`]).
pub fn backdrop_layer_around(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
    picture: PictureBox,
) -> Result<(u32, u32, Vec<u8>), AnnotateError> {
    let lay = backdrop.layout(width, height, picture);
    Ok((
        lay.width,
        lay.height,
        compose(backdrop, &lay, width, height, None)?,
    ))
}

/// Cuts the corners of a layer of the picture's size to the backdrop's rounded corners (alpha only).
pub fn round_corners(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
    pixels: &mut [u8],
) -> Result<(), AnnotateError> {
    round_corners_in(
        backdrop,
        width,
        height,
        pixels,
        PictureBox::whole(width, height),
    )
}

/// [`round_corners`] for a layer whose picture is only the rectangle `picture`: the corners of that rectangle are
/// cut, the layer outside it is left as it is.
pub fn round_corners_in(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
    pixels: &mut [u8],
    picture: PictureBox,
) -> Result<(), AnnotateError> {
    check(width, height, pixels)?;
    let b = picture.within(width, height);
    let g = backdrop.geometry(b.width, b.height);
    if g.radius <= 0.0 {
        return Ok(());
    }
    let inset =
        (g.radius.min(f64::from(b.width.min(b.height)) / 2.0).ceil() as u32 + 1).min(b.width);
    let (x0, y0) = (f64::from(b.x), f64::from(b.y));
    let (x1, y1) = (x0 + f64::from(b.width), y0 + f64::from(b.height));
    for y in 0..b.height {
        if y >= inset && b.height - y > inset {
            continue;
        }
        for x in (0..inset).chain(b.width.saturating_sub(inset).max(inset)..b.width) {
            let cov = coverage(
                f64::from(b.x + x) + 0.5,
                f64::from(b.y + y) + 0.5,
                x0,
                y0,
                x1,
                y1,
                g.radius,
            );
            if cov < 1.0 {
                let i = ((b.y + y) as usize * width as usize + (b.x + x) as usize) * 4 + 3;
                pixels[i] = (f64::from(pixels[i]) * cov).round() as u8;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn look(radius: f64, shadow: f64) -> Backdrop {
        Backdrop {
            fill: BackdropFill::Color {
                color: Color {
                    r: 255,
                    g: 255,
                    b: 255,
                    a: 255,
                },
            },
            padding: 8.0,
            radius,
            shadow,
        }
    }

    fn shadow_of(b: &Backdrop, w: u32, h: u32) -> Shadow {
        let lay = b.layout(w, h, PictureBox::whole(w, h));
        Shadow::build(&lay.geometry, lay.picture).unwrap().unwrap()
    }

    #[test]
    fn the_shadow_of_a_large_picture_stays_within_its_budget() {
        // the two buffers of the whole picture and the blur's reach were about 330 MB for 8000 x 6000
        // and a very wide one went over the budget while only the rows were bounded: 25000 x 517 at full strength
        // took 5.09 M cells a buffer, 65000 x 530 about 27 MiB
        for (w, h) in [
            (8000u32, 6000u32),
            (6000, 8000),
            (16000, 9000),
            (30000, 2000),
            (25000, 517),
            (65000, 530),
            (530, 65000),
            (500_000, 530),
            (530, 500_000),
            (16384, 16384),
        ] {
            for (radius, strength) in [
                (2.0, 100.0),
                (2.0, 50.0),
                (2.0, 25.0),
                (50.0, 100.0),
                (50.0, 1.0),
                (0.0, 100.0),
                (0.0, 0.5),
            ] {
                let s = shadow_of(&look(radius, strength), w, h);
                assert!(
                    s.cells() <= SHADOW_BUDGET
                        && s.mask.len() == s.cells()
                        && s.other.len() <= s.cells(),
                    "{w}x{h}, radius {radius}, shadow {strength}: {} cells at 1/{}",
                    s.cells(),
                    s.k
                );
            }
        }
        // a small picture is blurred whole, at full resolution, as before
        let s = shadow_of(&look(2.0, 100.0), 600, 400);
        assert_eq!((s.k, s.cells()), (1, s.cols * s.rows));
    }

    #[test]
    fn strips_and_a_reduced_resolution_give_the_same_shadow() {
        let (w, h) = (900u32, 700u32);
        let b = look(6.0, 100.0);
        let lay = b.layout(w, h, PictureBox::whole(w, h));
        let (g, p) = (&lay.geometry, lay.picture);
        let sigma = g.shadow_blur / 2.0;
        let rect = (
            f64::from(p.x),
            f64::from(p.y) + g.shadow_offset_y,
            f64::from(p.x + p.width),
            f64::from(p.y + p.height) + g.shadow_offset_y,
        );
        let make = |k: usize, strip: fn(&Shadow) -> usize| {
            let mut s = Shadow::plan(sigma, g.radius, rect, k);
            s.strip = strip(&s);
            s.mask = vec![0; s.cells()];
            s.other = vec![0; s.cells()];
            s
        };
        let mut whole = make(1, |s| s.rows);
        let mut strips = make(1, |_| 16);
        let mut coarse = make(2, |s| s.strip);
        // every column held, as before the columns between the two ends of the box were left out
        let mut columns = Shadow::plan(sigma, g.radius, rect, 1);
        (columns.cols, columns.left, columns.gap) =
            (columns.cols + columns.gap, columns.cols + columns.gap, 0);
        columns.strip = columns.rows;
        columns.mask = vec![0; columns.cells()];
        columns.other = vec![0; columns.cells()];
        assert!(whole.gap > 0 && coarse.gap > 0 && whole.cols + whole.gap == columns.cols);
        assert!(sigma / 2.0 >= SHADOW_MIN_SIGMA, "sigma {sigma}");
        let mut worst = 0.0f64;
        for y in 0..lay.height {
            for x in 0..lay.width {
                assert_eq!(whole.at(x, y), columns.at(x, y), "columns at {x},{y}");
            }
            for x in (0..lay.width).step_by(3) {
                let v = whole.at(x, y);
                assert_eq!(strips.at(x, y), v, "strips at {x},{y}");
                worst = worst.max((coarse.at(x, y) - v).abs());
            }
        }
        // less than one level of an 8-bit channel, before the shadow's opacity (0.6 at most)
        assert!(worst < 1.0 / 255.0, "the coarse shadow is off by {worst}");
    }
}
