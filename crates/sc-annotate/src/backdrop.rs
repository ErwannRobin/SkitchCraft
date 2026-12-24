//! The backdrop: the picture set on a larger background (a colour or a gradient), with rounded corners and a drop
//! shadow. It is a property of the document, applied last: after the annotations are drawn and the crop is cut.
//!
//! Every length is a share of the picture's shorter side, so a Retina capture and the same picture at 1x look the
//! same. The geometry ([`Backdrop::geometry`]) is mirrored by `app/src/backdrop/backdrop.ts`; both sides are checked
//! against `tests/fixtures/backdrop_geometry.json`. The screen shows the same thing with CSS: the background is a
//! `linear-gradient`, the shadow a `box-shadow` (Gaussian of sigma = blur / 2, drawn only outside the picture's
//! rounded box), the corners a rounded `clip-path`.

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

/// The blurred shadow of the picture's rounded box: a patch of the result starting at `(x, y)`.
struct Shadow {
    x: i64,
    y: i64,
    w: usize,
    h: usize,
    /// Opacity of the shadow before `shadow_opacity`, 0..=65535.
    mask: Vec<u16>,
}

impl Shadow {
    fn build(g: &BackdropGeometry, pw: u32, ph: u32) -> Result<Option<Self>, AnnotateError> {
        if g.shadow_opacity <= 0.0 {
            return Ok(None);
        }
        let sigma = g.shadow_blur / 2.0;
        let radii = if sigma >= 0.5 {
            box_sizes(sigma).map(|s| (s - 1) / 2)
        } else {
            [0; 3]
        };
        let reach = radii.iter().sum::<usize>() as i64 + 1;
        let pad = f64::from(g.pad);
        let (x0, y0) = (pad, pad + g.shadow_offset_y);
        let (x1, y1) = (x0 + f64::from(pw), y0 + f64::from(ph));
        let (bx, by) = (x0.floor() as i64 - reach, y0.floor() as i64 - reach);
        let w = (x1.ceil() as i64 + reach - bx) as usize;
        let h = (y1.ceil() as i64 + reach - by) as usize;
        let len = w
            .checked_mul(h)
            .ok_or(AnnotateError::Canvas(g.width, g.height))?;
        let mut mask: Vec<u16> = buffer(len, g.width, g.height)?;
        for row in 0..h {
            let py = (by + row as i64) as f64 + 0.5;
            for col in 0..w {
                let px = (bx + col as i64) as f64 + 0.5;
                mask[row * w + col] =
                    (coverage(px, py, x0, y0, x1, y1, g.radius) * 65535.0).round() as u16;
            }
        }
        if radii.iter().any(|&r| r > 0) {
            let mut other: Vec<u16> = buffer(len, g.width, g.height)?;
            for &r in &radii {
                box_blur(&mask, &mut other, w, h, r, true);
                box_blur(&other, &mut mask, w, h, r, false);
            }
        }
        Ok(Some(Shadow {
            x: bx,
            y: by,
            w,
            h,
            mask,
        }))
    }

    /// Opacity of the shadow at pixel `(x, y)` of the result, 0..=1 (before `shadow_opacity`).
    fn at(&self, x: u32, y: u32) -> f64 {
        let (cx, cy) = (i64::from(x) - self.x, i64::from(y) - self.y);
        if cx < 0 || cy < 0 || cx as usize >= self.w || cy as usize >= self.h {
            return 0.0;
        }
        f64::from(self.mask[cy as usize * self.w + cx as usize]) / 65535.0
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

/// Draws the result of `g.width` x `g.height`: the background, the shadow, and `picture` (when given, a
/// `width` x `height` RGBA buffer) with rounded corners, moved by the padding.
fn compose(
    backdrop: &Backdrop,
    g: &BackdropGeometry,
    width: u32,
    height: u32,
    picture: Option<&[u8]>,
) -> Result<Vec<u8>, AnnotateError> {
    let (ow, oh) = (g.width as usize, g.height as usize);
    let len = ow
        .checked_mul(oh)
        .and_then(|n| n.checked_mul(4))
        .ok_or(AnnotateError::Canvas(g.width, g.height))?;
    let mut out: Vec<u8> = buffer(len, g.width, g.height)?;
    let shadow = Shadow::build(g, width, height)?;
    let fill = Fill::new(backdrop.fill, g.width, g.height);
    let solid = match backdrop.fill {
        BackdropFill::Color { color } => Some(bytes(rgba(color))),
        BackdropFill::Gradient { .. } => None,
    };
    let pad = g.pad;
    let (x0, y0) = (f64::from(pad), f64::from(pad));
    let (x1, y1) = (x0 + f64::from(width), y0 + f64::from(height));
    // inside this inset of the picture's box every pixel is fully covered: the corners are not looked at
    let inset = g.radius.min(f64::from(width.min(height)) / 2.0).ceil() as u32 + 1;
    for y in 0..g.height {
        let in_rows = y >= pad && y < pad + height;
        let row = &mut out[y as usize * ow * 4..(y as usize + 1) * ow * 4];
        for x in 0..g.width {
            let o = &mut row[x as usize * 4..x as usize * 4 + 4];
            let inside = in_rows && x >= pad && x < pad + width;
            let cov = if !inside {
                // the shadow rectangle reaches outside the picture's own box: the corners count there too
                0.0
            } else if (x - pad >= inset && pad + width - x > inset)
                || (y - pad >= inset && pad + height - y > inset)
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
            let src = picture.filter(|_| inside).map(|p| {
                let i = ((y - pad) as usize * width as usize + (x - pad) as usize) * 4;
                [p[i], p[i + 1], p[i + 2], p[i + 3]]
            });
            // the picture's own pixel, untouched, wherever it hides everything under it
            if let Some(s) = src
                && cov >= 1.0
                && s[3] == 255
            {
                o.copy_from_slice(&s);
                continue;
            }
            let shade = match &shadow {
                Some(s) if cov < 1.0 => s.at(x, y) * g.shadow_opacity * (1.0 - cov),
                _ => 0.0,
            };
            if shade <= 0.0
                && src.is_none_or(|s| s[3] == 0 || cov <= 0.0)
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
                && cov > 0.0
                && s[3] > 0
            {
                let mut top = rgba(Color {
                    r: s[0],
                    g: s[1],
                    b: s[2],
                    a: s[3],
                });
                top[3] *= cov;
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
    check(width, height, pixels)?;
    let g = backdrop.geometry(width, height);
    Ok((
        g.width,
        g.height,
        compose(backdrop, &g, width, height, Some(pixels))?,
    ))
}

/// The backdrop without the picture (background and shadow), for a picture of `width` x `height`: its size and
/// pixels. A layered export puts the picture, cut by [`round_corners`], over it at `(pad, pad)`.
pub fn backdrop_layer(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
) -> Result<(u32, u32, Vec<u8>), AnnotateError> {
    let g = backdrop.geometry(width, height);
    Ok((
        g.width,
        g.height,
        compose(backdrop, &g, width, height, None)?,
    ))
}

/// Cuts the corners of a layer of the picture's size to the backdrop's rounded corners (alpha only).
pub fn round_corners(
    backdrop: &Backdrop,
    width: u32,
    height: u32,
    pixels: &mut [u8],
) -> Result<(), AnnotateError> {
    check(width, height, pixels)?;
    let g = backdrop.geometry(width, height);
    if g.radius <= 0.0 {
        return Ok(());
    }
    let inset = (g.radius.min(f64::from(width.min(height)) / 2.0).ceil() as u32 + 1).min(width);
    let (w, h) = (f64::from(width), f64::from(height));
    for y in 0..height {
        if y >= inset && height - y > inset {
            continue;
        }
        for x in (0..inset).chain(width.saturating_sub(inset).max(inset)..width) {
            let cov = coverage(
                f64::from(x) + 0.5,
                f64::from(y) + 0.5,
                0.0,
                0.0,
                w,
                h,
                g.radius,
            );
            if cov < 1.0 {
                let a = &mut pixels[(y as usize * width as usize + x as usize) * 4 + 3];
                *a = (f64::from(*a) * cov).round() as u8;
            }
        }
    }
    Ok(())
}
