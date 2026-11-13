//! 2x / 4x upscale: Lanczos3 on premultiplied alpha followed by a mild unsharp mask.

use std::f32::consts::PI;

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Work, blank, ensure_fits, px, px_mut};
use crate::{EditError, EditOutput, Progress};

/// Longest output side accepted (bounds the tap tables on extreme aspect ratios).
const MAX_OUTPUT_SIDE: u64 = 65_536;
const TAPS: usize = 6;
/// Output rows computed per parallel block.
const BLOCK: usize = 16;
/// Unsharp amount applied to the colour channels.
const SHARPEN: f32 = 0.45;

pub(crate) fn lanczos3(x: f32) -> f32 {
    let x = x.abs();
    if x < 1e-6 {
        1.0
    } else if x >= 3.0 {
        0.0
    } else {
        let px = PI * x;
        3.0 * px.sin() * (px / 3.0).sin() / (px * px)
    }
}

/// Resampling taps for one axis: the first source index and normalised weights per output index.
struct Taps {
    first: Vec<i32>,
    weights: Vec<[f32; TAPS]>,
}

impl Taps {
    fn new(src_len: usize, factor: usize) -> Self {
        let out_len = src_len * factor;
        let mut first = Vec::with_capacity(out_len);
        let mut weights = Vec::with_capacity(out_len);
        for o in 0..out_len {
            let centre = (o as f32 + 0.5) / factor as f32 - 0.5;
            let base = centre.floor() as i32 - 2;
            let mut w = [0f32; TAPS];
            for (k, wk) in w.iter_mut().enumerate() {
                *wk = lanczos3(centre - (base + k as i32) as f32);
            }
            let sum: f32 = w.iter().sum();
            w.iter_mut().for_each(|v| *v /= sum);
            first.push(base);
            weights.push(w);
        }
        Self { first, weights }
    }

    fn source_row(&self, out: usize, k: usize, src_len: usize) -> usize {
        (self.first[out] + k as i32).clamp(0, src_len as i32 - 1) as usize
    }
}

pub(crate) fn upscale(
    img: &RgbaImage,
    factor: u32,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    if factor != 2 && factor != 4 {
        return Err(EditError::Invalid(format!(
            "upscale factor must be 2 or 4 (got {factor})"
        )));
    }
    let (w, h) = img.dimensions();
    let (out_w, out_h) = (
        u64::from(w) * u64::from(factor),
        u64::from(h) * u64::from(factor),
    );
    ensure_fits(out_w, out_h, max_pixels)?;
    if out_w.max(out_h) > MAX_OUTPUT_SIDE {
        // The per-axis tap tables grow with the output length.
        return Err(EditError::TooLarge {
            width: out_w,
            height: out_h,
            max_pixels,
        });
    }
    let (wu, hu, f) = (w as usize, h as usize, factor as usize);
    let (ow, oh) = (wu * f, hu * f);
    let tx = Taps::new(wu, f);
    let ty = Taps::new(hu, f);
    let src = px(img);
    let mut out = blank(ow as u32, oh as u32);
    let blocks = oh.div_ceil(BLOCK) as u64;
    let work = Work::new(progress, blocks);
    px_mut(&mut out)
        .par_chunks_mut(ow * BLOCK)
        .enumerate()
        .try_for_each(|(block, rows)| {
            let y0 = block * BLOCK;
            let y1 = y0 + rows.len() / ow;
            render_block(src, (wu, hu), (&tx, &ty), (y0, y1), rows);
            work.advance(1, "Upscale")
        })?;
    Ok(EditOutput {
        image: out,
        notes: vec![format!("Upscaled {factor}x with Lanczos (not ML).")],
    })
}

/// Computes output rows `y0..y1` into `rows` (straight RGBA8).
fn render_block(
    src: &[[u8; 4]],
    (w, h): (usize, usize),
    (tx, ty): (&Taps, &Taps),
    (y0, y1): (usize, usize),
    rows: &mut [[u8; 4]],
) {
    let ow = tx.first.len();
    let oh = ty.first.len();
    // One extra row above and below feeds the unsharp mask.
    let (ya, yb) = (y0.saturating_sub(1), (y1 + 1).min(oh));
    let mut lo = usize::MAX;
    let mut hi = 0;
    for y in ya..yb {
        lo = lo.min(ty.source_row(y, 0, h));
        hi = hi.max(ty.source_row(y, TAPS - 1, h));
    }
    let row_len = ow * 4;
    let mut horizontal = vec![0f32; (hi - lo + 1) * row_len];
    let mut premult_row = vec![0f32; w * 4];
    for (i, dst) in horizontal.chunks_exact_mut(row_len).enumerate() {
        let line = &src[(lo + i) * w..(lo + i + 1) * w];
        for (p, d) in line.iter().zip(premult_row.as_chunks_mut::<4>().0) {
            let a = f32::from(p[3]);
            d[0] = f32::from(p[0]) * a / 255.0;
            d[1] = f32::from(p[1]) * a / 255.0;
            d[2] = f32::from(p[2]) * a / 255.0;
            d[3] = a;
        }
        for (x, out) in dst.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let first = tx.first[x];
            let mut acc = [0f32; 4];
            for (k, &wk) in tx.weights[x].iter().enumerate() {
                let sx = (first + k as i32).clamp(0, w as i32 - 1) as usize;
                for c in 0..4 {
                    acc[c] += wk * premult_row[sx * 4 + c];
                }
            }
            *out = acc;
        }
    }
    let mut vertical = vec![0f32; (yb - ya) * row_len];
    for (i, dst) in vertical.chunks_exact_mut(row_len).enumerate() {
        let y = ya + i;
        for (k, &wk) in ty.weights[y].iter().enumerate() {
            let r = ty.source_row(y, k, h) - lo;
            let line = &horizontal[r * row_len..(r + 1) * row_len];
            for (d, s) in dst.iter_mut().zip(line) {
                *d += wk * s;
            }
        }
    }
    for y in y0..y1 {
        let r = y - ya;
        let up = if y == 0 { r } else { r - 1 };
        let down = if y + 1 >= oh { r } else { r + 1 };
        let line = |i: usize| &vertical[i * row_len..(i + 1) * row_len];
        let (cur, above, below) = (line(r), line(up), line(down));
        let dst = &mut rows[(y - y0) * ow..(y - y0 + 1) * ow];
        for (x, p) in dst.iter_mut().enumerate() {
            let (xl, xr) = (x.saturating_sub(1), (x + 1).min(ow - 1));
            let a = cur[x * 4 + 3].clamp(0.0, 255.0);
            if a < 0.5 {
                *p = [0; 4];
                continue;
            }
            let mut rgb = [0f32; 3];
            for (c, v) in rgb.iter_mut().enumerate() {
                let at = |l: &[f32], xx: usize| l[xx * 4 + c];
                let blur = (at(above, xl)
                    + 2.0 * at(above, x)
                    + at(above, xr)
                    + 2.0 * (at(cur, xl) + 2.0 * at(cur, x) + at(cur, xr))
                    + at(below, xl)
                    + 2.0 * at(below, x)
                    + at(below, xr))
                    / 16.0;
                let centre = at(cur, x);
                let sharpened = (centre + SHARPEN * (centre - blur)).clamp(0.0, a);
                *v = (sharpened * 255.0 / a).round().clamp(0.0, 255.0);
            }
            *p = [rgb[0] as u8, rgb[1] as u8, rgb[2] as u8, a.round() as u8];
        }
    }
}
