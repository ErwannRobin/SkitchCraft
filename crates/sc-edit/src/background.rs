//! Background removal: Apple Vision mask or a border flood fill for plain backgrounds.

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Work, ensure_fits, px, px_mut};
use crate::{EditError, EditOutput, Progress, RemoveBackgroundMethod, vision};

/// Tolerance bounds (Euclidean RGB distance) for the flood fill.
const MIN_TOLERANCE: f32 = 16.0;
const MAX_TOLERANCE: f32 = 64.0;
/// A border whose 90th-percentile deviation exceeds this is not "plain".
const UNIFORM_SPREAD: f32 = 24.0;
/// Feather kernel (binomial, about 1.5 px edge).
const KERNEL: [u32; 5] = [1, 4, 6, 4, 1];
/// Result coverage outside this range earns a caveat.
const MIN_REMOVED: f64 = 0.01;
const MAX_REMOVED: f64 = 0.98;

pub(crate) fn remove_background(
    img: &RgbaImage,
    method: RemoveBackgroundMethod,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    ensure_fits(u64::from(img.width()), u64::from(img.height()), max_pixels)?;
    match method {
        RemoveBackgroundMethod::Vision => by_vision(img, progress),
        RemoveBackgroundMethod::Flat => by_flat_fill(img, progress),
        RemoveBackgroundMethod::Auto if vision::available() => match by_vision(img, progress) {
            Err(EditError::Cancelled) => Err(EditError::Cancelled),
            Err(e) => {
                let mut out = by_flat_fill(img, progress)?;
                out.notes.insert(
                    0,
                    format!("Apple Vision did not work ({e}); used the flat fill instead."),
                );
                Ok(out)
            }
            ok => ok,
        },
        RemoveBackgroundMethod::Auto => by_flat_fill(img, progress),
    }
}

fn coverage_caveat(removed: f64) -> Option<String> {
    if removed < MIN_REMOVED {
        Some("Caveat: almost nothing was removed; the background may not be plain.".into())
    } else if removed > MAX_REMOVED {
        Some("Caveat: almost everything was removed; the subject may match the background.".into())
    } else {
        None
    }
}

fn by_vision(img: &RgbaImage, progress: &Progress) -> Result<EditOutput, EditError> {
    progress.check()?;
    progress.report(0.05, "Removing background (Apple Vision)");
    let mask = vision::foreground_mask(img, progress)?;
    progress.check()?;
    let n = img.width() as usize * img.height() as usize;
    if mask.len() != n {
        return Err(EditError::Failed(
            "Apple Vision returned a mask of the wrong size".into(),
        ));
    }
    let mut out = img.clone();
    px_mut(&mut out)
        .par_iter_mut()
        .zip(mask.par_iter())
        .for_each(|(p, &m)| {
            p[3] = (f32::from(p[3]) * m.clamp(0.0, 1.0)).round() as u8;
        });
    let kept: f64 = mask.par_iter().map(|&m| f64::from(m.clamp(0.0, 1.0))).sum();
    let mut notes = vec!["Background removed with Apple Vision (foreground mask).".to_string()];
    notes.extend(coverage_caveat(1.0 - kept / n as f64));
    Ok(EditOutput { image: out, notes })
}

fn by_flat_fill(img: &RgbaImage, progress: &Progress) -> Result<EditOutput, EditError> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    let src = px(img);
    let n = w * h;
    let work = Work::new(progress, 2 * n as u64);
    let border = border_pixels(w, h);
    let colours: Vec<[u8; 3]> = border
        .iter()
        .map(|&(x, y)| {
            let p = src[y * w + x];
            [p[0], p[1], p[2]]
        })
        .collect();
    let background = median_colour(&colours);
    let mut deviations: Vec<f32> = colours.iter().map(|c| distance(*c, background)).collect();
    deviations.sort_by(f32::total_cmp);
    let spread = deviations[deviations.len() * 9 / 10];
    let tolerance = (spread * 1.5 + 12.0).clamp(MIN_TOLERANCE, MAX_TOLERANCE);

    let matches = |i: usize| {
        let p = src[i];
        distance([p[0], p[1], p[2]], background) <= tolerance
    };
    let mut bg = vec![0u8; n];
    let filled = flood_fill(
        &mut bg,
        w,
        h,
        &border,
        &matches,
        &work,
        "Finding background",
    )?;
    work.check()?;

    let mut out = img.clone();
    if filled > 0 {
        feather(&bg, &mut out, w, h, &work)?;
    }
    let removed = filled as f64 / n as f64;
    let mut notes = vec![format!(
        "Background removed by border flood fill (flat), colour rgb({}, {}, {}), tolerance {:.0}.",
        background[0], background[1], background[2], tolerance
    )];
    if spread > UNIFORM_SPREAD {
        notes.push("Caveat: the border is not uniform; the result may be rough.".into());
    }
    notes.extend(coverage_caveat(removed));
    Ok(EditOutput { image: out, notes })
}

pub(crate) fn distance(a: [u8; 3], b: [u8; 3]) -> f32 {
    let d = |i: usize| f32::from(a[i]) - f32::from(b[i]);
    (d(0) * d(0) + d(1) * d(1) + d(2) * d(2)).sqrt()
}

/// Every pixel on the image border, each once.
fn border_pixels(w: usize, h: usize) -> Vec<(usize, usize)> {
    let mut v = Vec::with_capacity(2 * (w + h));
    for x in 0..w {
        v.push((x, 0));
        if h > 1 {
            v.push((x, h - 1));
        }
    }
    for y in 1..h.saturating_sub(1) {
        v.push((0, y));
        if w > 1 {
            v.push((w - 1, y));
        }
    }
    v
}

fn median_colour(colours: &[[u8; 3]]) -> [u8; 3] {
    let median = |c: usize| {
        let mut v: Vec<u8> = colours.iter().map(|p| p[c]).collect();
        v.sort_unstable();
        v[v.len() / 2]
    };
    [median(0), median(1), median(2)]
}

/// 4-connected scanline flood fill from every matching seed pixel; marks `bg` and returns the count.
pub(crate) fn flood_fill(
    bg: &mut [u8],
    w: usize,
    h: usize,
    seeds: &[(usize, usize)],
    matches: &impl Fn(usize) -> bool,
    work: &Work,
    stage: &str,
) -> Result<usize, EditError> {
    let mut stack: Vec<(usize, usize)> = seeds.to_vec();
    let mut filled = 0usize;
    let mut reported = 0usize;
    while let Some((x, y)) = stack.pop() {
        let row = y * w;
        if bg[row + x] != 0 || !matches(row + x) {
            continue;
        }
        let open = |bg: &[u8], xx: usize| bg[row + xx] == 0 && matches(row + xx);
        let mut left = x;
        while left > 0 && open(bg, left - 1) {
            left -= 1;
        }
        let mut right = x;
        while right + 1 < w && open(bg, right + 1) {
            right += 1;
        }
        bg[row + left..=row + right].fill(255);
        filled += right - left + 1;
        for ny in [y.wrapping_sub(1), y + 1] {
            if ny >= h {
                continue;
            }
            let nrow = ny * w;
            let mut in_run = false;
            for xx in left..=right {
                let free = bg[nrow + xx] == 0 && matches(nrow + xx);
                if free && !in_run {
                    stack.push((xx, ny));
                }
                in_run = free;
            }
        }
        if filled - reported >= 1 << 20 {
            work.advance((filled - reported) as u64, stage)?;
            reported = filled;
        }
    }
    work.advance((filled - reported) as u64, stage)?;
    Ok(filled)
}

/// Multiplies alpha by one minus the blurred background mask.
fn feather(
    bg: &[u8],
    out: &mut RgbaImage,
    w: usize,
    h: usize,
    work: &Work,
) -> Result<(), EditError> {
    let mut horizontal = vec![0u8; w * h];
    horizontal
        .par_chunks_mut(w)
        .enumerate()
        .try_for_each(|(y, dst)| {
            let line = &bg[y * w..(y + 1) * w];
            for (x, d) in dst.iter_mut().enumerate() {
                let mut sum = 0u32;
                for (k, &wk) in KERNEL.iter().enumerate() {
                    let sx = (x + k).saturating_sub(2).min(w - 1);
                    sum += wk * u32::from(line[sx]);
                }
                *d = (sum / 16) as u8;
            }
            work.advance(w as u64 / 2, "Feathering edge")
        })?;
    px_mut(out)
        .par_chunks_mut(w)
        .enumerate()
        .try_for_each(|(y, row)| {
            for (x, p) in row.iter_mut().enumerate() {
                let mut sum = 0u32;
                for (k, &wk) in KERNEL.iter().enumerate() {
                    let sy = (y + k).saturating_sub(2).min(h - 1);
                    sum += wk * u32::from(horizontal[sy * w + x]);
                }
                let keep = 255 - sum / 16;
                p[3] = ((u32::from(p[3]) * keep + 127) / 255) as u8;
            }
            work.advance(w as u64 / 2, "Feathering edge")
        })
}
