//! Perspective correction: map a quad of the image onto a rectangle.

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Work, blank, ensure_fits, px, px_mut};
use crate::{EditError, EditOutput, Point, Progress, Quad};

/// Projective map from the unit square to the quad (TL, TR, BR, BL), after Heckbert.
struct Homography {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
    g: f64,
    h: f64,
}

impl Homography {
    fn unit_square_to(q: &Quad) -> Option<Self> {
        let [p0, p1, p2, p3] = *q;
        let sx = p0.x - p1.x + p2.x - p3.x;
        let sy = p0.y - p1.y + p2.y - p3.y;
        let (dx1, dy1) = (p1.x - p2.x, p1.y - p2.y);
        let (dx2, dy2) = (p3.x - p2.x, p3.y - p2.y);
        let den = dx1 * dy2 - dx2 * dy1;
        if den.abs() < 1e-12 {
            return None;
        }
        let g = (sx * dy2 - dx2 * sy) / den;
        let h = (dx1 * sy - sx * dy1) / den;
        Some(Self {
            a: p1.x - p0.x + g * p1.x,
            b: p3.x - p0.x + h * p3.x,
            c: p0.x,
            d: p1.y - p0.y + g * p1.y,
            e: p3.y - p0.y + h * p3.y,
            f: p0.y,
            g,
            h,
        })
    }

    fn map(&self, u: f64, v: f64) -> (f64, f64) {
        let w = self.g * u + self.h * v + 1.0;
        (
            (self.a * u + self.b * v + self.c) / w,
            (self.d * u + self.e * v + self.f) / w,
        )
    }
}

fn distance(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

/// Checks that the quad is finite, non-degenerate and convex.
fn validate(q: &Quad) -> Result<(), EditError> {
    if q.iter().any(|p| !p.x.is_finite() || !p.y.is_finite()) {
        return Err(EditError::Invalid("quad has non-finite coordinates".into()));
    }
    let crosses: Vec<f64> = (0..4)
        .map(|i| {
            let (a, b, c) = (q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
            (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
        })
        .collect();
    let positive = crosses.iter().all(|&c| c > 1e-9);
    let negative = crosses.iter().all(|&c| c < -1e-9);
    if !positive && !negative {
        return Err(EditError::Invalid(
            "quad must be convex and non-degenerate".into(),
        ));
    }
    Ok(())
}

pub(crate) fn perspective(
    img: &RgbaImage,
    quad: &Quad,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    validate(quad)?;
    let [tl, tr, br, bl] = *quad;
    let width = distance(tl, tr).max(distance(bl, br)).round().max(1.0);
    let height = distance(tl, bl).max(distance(tr, br)).round().max(1.0);
    let too_big = f64::from(u32::MAX);
    let (ow, oh) = (width.min(too_big) as u64, height.min(too_big) as u64);
    ensure_fits(ow, oh, max_pixels)?;
    let homography = Homography::unit_square_to(quad)
        .ok_or_else(|| EditError::Invalid("quad must be convex and non-degenerate".into()))?;
    let (ow, oh) = (ow as usize, oh as usize);
    let (w, h) = (img.width() as usize, img.height() as usize);
    let src = px(img);
    let mut out = blank(ow as u32, oh as u32);
    let work = Work::new(progress, oh as u64);
    px_mut(&mut out)
        .par_chunks_mut(ow)
        .enumerate()
        .try_for_each(|(y, row)| {
            let v = (y as f64 + 0.5) / oh as f64;
            for (x, dst) in row.iter_mut().enumerate() {
                let u = (x as f64 + 0.5) / ow as f64;
                let (sx, sy) = homography.map(u, v);
                *dst = sample(src, w, h, sx - 0.5, sy - 0.5);
            }
            work.advance(1, "Perspective")
        })?;
    Ok(EditOutput {
        image: out,
        notes: vec![format!("Perspective corrected to {ow}x{oh}.")],
    })
}

/// Catmull-Rom weights for a fractional offset `t` in 0..1.
fn cubic(t: f32) -> [f32; 4] {
    let (t2, t3) = (t * t, t * t * t);
    [
        -0.5 * t3 + t2 - 0.5 * t,
        1.5 * t3 - 2.5 * t2 + 1.0,
        -1.5 * t3 + 2.0 * t2 + 0.5 * t,
        0.5 * t3 - 0.5 * t2,
    ]
}

/// Bicubic sample at `(x, y)` (pixel-centre coordinates) on premultiplied alpha, edges clamped.
fn sample(src: &[[u8; 4]], w: usize, h: usize, x: f64, y: f64) -> [u8; 4] {
    let x = x.clamp(-1.0, w as f64);
    let y = y.clamp(-1.0, h as f64);
    let (fx, fy) = (x.floor(), y.floor());
    let (wx, wy) = (cubic((x - fx) as f32), cubic((y - fy) as f32));
    let (ix, iy) = (fx as i32, fy as i32);
    let mut acc = [0f32; 4];
    for (j, &wyj) in wy.iter().enumerate() {
        let yy = (iy + j as i32 - 1).clamp(0, h as i32 - 1) as usize;
        let line = &src[yy * w..(yy + 1) * w];
        for (i, &wxi) in wx.iter().enumerate() {
            let p = line[(ix + i as i32 - 1).clamp(0, w as i32 - 1) as usize];
            let wgt = wxi * wyj;
            let a = f32::from(p[3]);
            let k = wgt * a / 255.0;
            acc[0] += k * f32::from(p[0]);
            acc[1] += k * f32::from(p[1]);
            acc[2] += k * f32::from(p[2]);
            acc[3] += wgt * a;
        }
    }
    let a = acc[3].clamp(0.0, 255.0);
    if a < 0.5 {
        return [0; 4];
    }
    let c = |v: f32| (v.clamp(0.0, a) * 255.0 / a).round() as u8;
    [c(acc[0]), c(acc[1]), c(acc[2]), a.round() as u8]
}
