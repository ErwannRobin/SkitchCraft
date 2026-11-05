//! Exact pixel operations: rotate, flip, crop.

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Px, blank, ensure_fits, px, px_mut};
use crate::{EditError, EditOutput, FlipAxis, Rect};

const TILE: usize = 64;

/// Fills `out` (`out_w` pixels per row) where pixel `(x, y)` is `f(x, y)`, in cache-friendly tiles.
fn fill_tiled(out: &mut RgbaImage, f: impl Fn(usize, usize) -> Px + Sync) {
    let out_w = out.width() as usize;
    if out_w == 0 {
        return;
    }
    px_mut(out)
        .par_chunks_mut(out_w * TILE)
        .enumerate()
        .for_each(|(band, rows)| {
            let y_start = band * TILE;
            for x0 in (0..out_w).step_by(TILE) {
                let x1 = (x0 + TILE).min(out_w);
                for (r, row) in rows.chunks_exact_mut(out_w).enumerate() {
                    for (x, dst) in row.iter_mut().enumerate().take(x1).skip(x0) {
                        *dst = f(x, y_start + r);
                    }
                }
            }
        });
}

fn output(image: RgbaImage) -> EditOutput {
    EditOutput {
        image,
        notes: Vec::new(),
    }
}

/// Clockwise rotation by `quarter_turns` (1..=3) quarter turns.
pub(crate) fn rotate(
    img: &RgbaImage,
    quarter_turns: u8,
    max_pixels: u64,
) -> Result<EditOutput, EditError> {
    if !(1..=3).contains(&quarter_turns) {
        return Err(EditError::Invalid(format!(
            "quarterTurns must be 1, 2 or 3 (got {quarter_turns})"
        )));
    }
    let (w, h) = img.dimensions();
    ensure_fits(u64::from(w), u64::from(h), max_pixels)?;
    let (wu, hu) = (w as usize, h as usize);
    let src = px(img);
    let mut out = if quarter_turns == 2 {
        blank(w, h)
    } else {
        blank(h, w)
    };
    match quarter_turns {
        1 => fill_tiled(&mut out, |x, y| src[(hu - 1 - x) * wu + y]),
        2 => fill_tiled(&mut out, |x, y| src[(hu - 1 - y) * wu + (wu - 1 - x)]),
        _ => fill_tiled(&mut out, |x, y| src[x * wu + (wu - 1 - y)]),
    }
    Ok(output(out))
}

/// Mirror along `axis`.
pub(crate) fn flip(
    img: &RgbaImage,
    axis: FlipAxis,
    max_pixels: u64,
) -> Result<EditOutput, EditError> {
    let (w, h) = img.dimensions();
    ensure_fits(u64::from(w), u64::from(h), max_pixels)?;
    let (wu, hu) = (w as usize, h as usize);
    let src = px(img);
    let mut out = blank(w, h);
    match axis {
        FlipAxis::Horizontal => fill_tiled(&mut out, |x, y| src[y * wu + (wu - 1 - x)]),
        FlipAxis::Vertical => fill_tiled(&mut out, |x, y| src[(hu - 1 - y) * wu + x]),
    }
    Ok(output(out))
}

/// Crop to `rect` (negative width/height are normalised), snapped outward to whole pixels and clipped.
pub(crate) fn crop(img: &RgbaImage, rect: Rect, max_pixels: u64) -> Result<EditOutput, EditError> {
    let (w, h) = img.dimensions();
    if ![rect.x, rect.y, rect.width, rect.height]
        .iter()
        .all(|v| v.is_finite())
    {
        return Err(EditError::Invalid("crop rectangle is not finite".into()));
    }
    // Negative extents mean the rectangle was dragged backwards: normalise before snapping.
    let (rx, rw) = if rect.width < 0.0 {
        (rect.x + rect.width, -rect.width)
    } else {
        (rect.x, rect.width)
    };
    let (ry, rh) = if rect.height < 0.0 {
        (rect.y + rect.height, -rect.height)
    } else {
        (rect.y, rect.height)
    };
    let clip = |v: f64, max: u32| v.clamp(0.0, f64::from(max)) as usize;
    let x0 = clip(rx.floor(), w);
    let y0 = clip(ry.floor(), h);
    let x1 = clip((rx + rw).ceil(), w);
    let y1 = clip((ry + rh).ceil(), h);
    if x1 <= x0 || y1 <= y0 {
        return Err(EditError::Invalid("crop rectangle is empty".into()));
    }
    let (cw, ch) = (x1 - x0, y1 - y0);
    ensure_fits(cw as u64, ch as u64, max_pixels)?;
    let src = px(img);
    let wu = w as usize;
    let mut out = blank(cw as u32, ch as u32);
    px_mut(&mut out)
        .par_chunks_mut(cw)
        .enumerate()
        .for_each(|(i, row)| {
            let start = (y0 + i) * wu + x0;
            row.copy_from_slice(&src[start..start + cw]);
        });
    Ok(output(out))
}
