//! Resize to exact pixel dimensions: Lanczos3 on premultiplied alpha (separable, scale-aware taps).

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Work, blank, ensure_fits, px, px_mut};
use crate::upscale::lanczos3;
use crate::{EditError, EditOutput, Progress};

/// Largest accepted output side.
const MAX_SIDE: u32 = 65_536;
/// Accumulator memory per parallel block (bytes).
const BLOCK_BYTES: usize = 64 << 20;

/// Resampling taps for one axis, normalised, in a flat table.
struct Axis {
    first: Vec<i32>,
    start: Vec<usize>,
    weights: Vec<f32>,
}

impl Axis {
    fn new(src_len: usize, out_len: usize) -> Self {
        let scale = src_len as f64 / out_len as f64;
        let stretch = scale.max(1.0);
        let support = 3.0 * stretch;
        let mut first = Vec::with_capacity(out_len);
        let mut start = Vec::with_capacity(out_len + 1);
        let mut weights = Vec::new();
        for o in 0..out_len {
            let centre = (o as f64 + 0.5) * scale - 0.5;
            let lo = (centre - support).ceil() as i32;
            let hi = (centre + support).floor() as i32;
            start.push(weights.len());
            first.push(lo);
            let from = weights.len();
            for i in lo..=hi {
                weights.push(lanczos3(((f64::from(i) - centre) / stretch) as f32));
            }
            let sum: f32 = weights[from..].iter().sum();
            if sum.abs() > 1e-8 {
                weights[from..].iter_mut().for_each(|w| *w /= sum);
            }
        }
        start.push(weights.len());
        Self {
            first,
            start,
            weights,
        }
    }

    /// First source index and weights for output index `o` (indices clamp at the edges).
    fn taps(&self, o: usize) -> (i32, &[f32]) {
        (
            self.first[o],
            &self.weights[self.start[o]..self.start[o + 1]],
        )
    }

    /// Source row range `[lo, hi]` (clamped) read by outputs `o0..o1`.
    fn span(&self, o0: usize, o1: usize, src_len: usize) -> (usize, usize) {
        let max = src_len as i32 - 1;
        let mut lo = i32::MAX;
        let mut hi = i32::MIN;
        for o in o0..o1 {
            let (f, w) = self.taps(o);
            lo = lo.min(f.clamp(0, max));
            hi = hi.max((f + w.len() as i32 - 1).clamp(0, max));
        }
        (lo as usize, hi as usize)
    }
}

pub(crate) fn resize(
    img: &RgbaImage,
    width: u32,
    height: u32,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    if !(1..=MAX_SIDE).contains(&width) || !(1..=MAX_SIDE).contains(&height) {
        return Err(EditError::Invalid(format!(
            "size must be between 1 and {MAX_SIDE} px per side (got {width}x{height})"
        )));
    }
    ensure_fits(u64::from(width), u64::from(height), max_pixels)?;
    let (w, h) = img.dimensions();
    if (w, h) == (width, height) {
        return Ok(EditOutput {
            image: img.clone(),
            notes: Vec::new(),
        });
    }
    if w == 0 || h == 0 {
        return Err(EditError::Invalid("image is empty".into()));
    }
    let (wu, hu, ow, oh) = (w as usize, h as usize, width as usize, height as usize);
    let ax = Axis::new(wu, ow);
    let ay = Axis::new(hu, oh);
    // Enough blocks to keep every thread busy, but each block's accumulators stay within BLOCK_BYTES.
    let by_threads = oh.div_ceil(rayon::current_num_threads() * 4).clamp(1, 64);
    let rows_per_block = by_threads.min((BLOCK_BYTES / (ow * 16)).max(1));
    let src = px(img);
    let mut out = blank(width, height);
    let work = Work::new(progress, oh.div_ceil(rows_per_block) as u64);
    px_mut(&mut out)
        .par_chunks_mut(ow * rows_per_block)
        .enumerate()
        .try_for_each(|(block, rows)| {
            let y0 = block * rows_per_block;
            let y1 = y0 + rows.len() / ow;
            render_block(src, (wu, hu), (&ax, &ay), (y0, y1), rows);
            work.advance(1, "Resize")
        })?;
    Ok(EditOutput {
        image: out,
        notes: vec![format!("Resized {w}x{h} to {width}x{height} with Lanczos.")],
    })
}

/// Weight of source row `r` (a clamped index) in output row `y`.
fn row_weight(ay: &Axis, y: usize, r: usize, h: usize) -> f32 {
    let (first, taps) = ay.taps(y);
    let (r, h) = (r as i64, h as i64);
    let first = i64::from(first);
    if r > 0 && r < h - 1 {
        let k = r - first;
        return if (0..taps.len() as i64).contains(&k) {
            taps[k as usize]
        } else {
            0.0
        };
    }
    // Edge rows also receive every tap that falls outside the image.
    taps.iter()
        .enumerate()
        .filter(|(k, _)| {
            let s = first + *k as i64;
            s == r || (r == 0 && s < 0) || (r == h - 1 && s > h - 1)
        })
        .map(|(_, w)| *w)
        .sum()
}

/// Computes output rows `y0..y1` into `rows` (straight RGBA8).
///
/// Source rows are streamed one at a time into per-output-row accumulators, so memory stays at
/// `(y1 - y0) * ow * 16` bytes however extreme the scale.
fn render_block(
    src: &[[u8; 4]],
    (w, h): (usize, usize),
    (ax, ay): (&Axis, &Axis),
    (y0, y1): (usize, usize),
    rows: &mut [[u8; 4]],
) {
    let ow = ax.first.len();
    let (lo, hi) = ay.span(y0, y1, h);
    let row_len = ow * 4;
    let mut acc = vec![0f32; (y1 - y0) * row_len];
    let mut premult = vec![0f32; w * 4];
    let mut horizontal = vec![0f32; row_len];
    for r in lo..=hi {
        let weights: Vec<f32> = (y0..y1).map(|y| row_weight(ay, y, r, h)).collect();
        if weights.iter().all(|&v| v == 0.0) {
            continue;
        }
        let line = &src[r * w..(r + 1) * w];
        for (p, d) in line.iter().zip(premult.as_chunks_mut::<4>().0) {
            let a = f32::from(p[3]);
            d[0] = f32::from(p[0]) * a / 255.0;
            d[1] = f32::from(p[1]) * a / 255.0;
            d[2] = f32::from(p[2]) * a / 255.0;
            d[3] = a;
        }
        for (x, out) in horizontal.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (first, taps) = ax.taps(x);
            let mut sum = [0f32; 4];
            for (k, &wk) in taps.iter().enumerate() {
                let sx = (first + k as i32).clamp(0, w as i32 - 1) as usize;
                for c in 0..4 {
                    sum[c] += wk * premult[sx * 4 + c];
                }
            }
            *out = sum;
        }
        for (acc_row, &wk) in acc.chunks_exact_mut(row_len).zip(&weights) {
            if wk != 0.0 {
                for (d, s) in acc_row.iter_mut().zip(&horizontal) {
                    *d += wk * s;
                }
            }
        }
    }
    for (acc_row, dst) in acc.chunks_exact(row_len).zip(rows.chunks_exact_mut(ow)) {
        for (p, v) in dst.iter_mut().zip(acc_row.as_chunks::<4>().0) {
            let a = v[3].clamp(0.0, 255.0);
            if a < 0.5 {
                *p = [0; 4];
                continue;
            }
            let un = |c: f32| (c.clamp(0.0, a) * 255.0 / a).round().clamp(0.0, 255.0) as u8;
            *p = [un(v[0]), un(v[1]), un(v[2]), a.round() as u8];
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicBool;

    use image::Rgba;

    use super::*;
    use crate::{EditOp, apply};

    fn run(img: &RgbaImage, width: u32, height: u32, max: u64) -> Result<RgbaImage, EditError> {
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        apply(img, &EditOp::Resize { width, height }, max, &progress).map(|o| o.image)
    }

    fn checker(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| {
            if (x / 4 + y / 4) % 2 == 0 {
                Rgba([240, 30, 30, 255])
            } else {
                Rgba([20, 20, 200, 255])
            }
        })
    }

    #[test]
    fn exact_dimensions_both_directions() {
        let img = checker(37, 23);
        for (w, h) in [(1, 1), (5, 40), (37, 23), (100, 3), (74, 46), (20, 11)] {
            assert_eq!(run(&img, w, h, 1 << 28).unwrap().dimensions(), (w, h));
        }
    }

    #[test]
    fn one_by_one_is_average_like() {
        let out = run(&checker(32, 32), 1, 1, 1 << 28).unwrap();
        let p = out.get_pixel(0, 0);
        assert_eq!(p[3], 255);
        assert!(p[0] > 90 && p[0] < 170 && p[2] > 70 && p[2] < 150, "{p:?}");
    }

    #[test]
    fn flat_colour_stays_flat() {
        let img = RgbaImage::from_pixel(9, 7, Rgba([10, 200, 90, 255]));
        let out = run(&img, 31, 3, 1 << 28).unwrap();
        assert!(out.pixels().all(|p| p.0 == [10, 200, 90, 255]));
    }

    #[test]
    fn transparent_edges_do_not_bleed_colour() {
        let img = RgbaImage::from_fn(8, 8, |x, _| {
            if x < 4 {
                Rgba([255, 0, 0, 255])
            } else {
                Rgba([0, 255, 0, 0])
            }
        });
        let out = run(&img, 16, 16, 1 << 28).unwrap();
        assert!(out.pixels().all(|p| p[3] == 0 || p[1] < 40), "green leaked");
    }

    #[test]
    fn limits() {
        let img = checker(4, 4);
        assert!(matches!(
            run(&img, 0, 4, 1 << 28),
            Err(EditError::Invalid(_))
        ));
        assert!(matches!(
            run(&img, 65_537, 1, u64::MAX),
            Err(EditError::Invalid(_))
        ));
        assert!(matches!(
            run(&img, 100, 100, 9_999),
            Err(EditError::TooLarge { .. })
        ));
        // Max side works for a thin image.
        assert_eq!(
            run(&checker(3, 1), 65_536, 1, 1 << 28)
                .unwrap()
                .dimensions(),
            (65_536, 1)
        );
    }

    #[test]
    fn extreme_aspect_change_stays_correct_and_small() {
        // Previously buffered every spanned source row: 4000 rows x 4000 px x 16 B per block.
        let img = RgbaImage::from_fn(2000, 2000, |x, y| {
            Rgba([(x % 256) as u8, (y % 256) as u8, 77, 255])
        });
        let out = run(&img, 2000, 5, 1 << 28).unwrap();
        assert_eq!(out.dimensions(), (2000, 5));
        assert!(out.pixels().all(|p| p[3] == 255 && p[2] == 77));
    }

    #[test]
    fn edge_rows_keep_full_weight() {
        // A flat image must stay flat on every row, including clamped edges, when downscaling.
        let img = RgbaImage::from_pixel(7, 50, Rgba([90, 160, 30, 255]));
        let out = run(&img, 3, 4, 1 << 28).unwrap();
        assert!(out.pixels().all(|p| p.0 == [90, 160, 30, 255]));
    }

    #[test]
    fn cancel_is_honoured() {
        let cancel = AtomicBool::new(true);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        let op = EditOp::Resize {
            width: 8,
            height: 8,
        };
        assert!(matches!(
            apply(&checker(4, 4), &op, 1 << 28, &progress),
            Err(EditError::Cancelled)
        ));
    }
}
