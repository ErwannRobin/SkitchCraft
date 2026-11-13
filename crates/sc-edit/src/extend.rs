//! Canvas extension with content-aware fill (multi-scale PatchMatch, not generative).

use std::borrow::Cow;

use image::RgbaImage;
use rayon::prelude::*;

use crate::patchmatch::{
    Field, Geom, MAX_RADIUS, Match, Pass, Targets, random_matches, search_pass, upsample_matches,
    vote,
};
use crate::raster::{
    Px, Work, blank, ensure_fits, is_opaque, premultiplied, px, px_mut, unpremultiply,
};
use crate::{EditError, EditOutput, Progress};

/// The coarsest level has a canvas long side at most this long.
const COARSEST_SIDE: u32 = 64;
/// Width of the colour-correction ramp that hides the seam, in pixels.
const SEAM: i32 = 8;
/// Smallest source side kept while descending the pyramid.
const MIN_SOURCE: u32 = 3;

/// Largest extended canvas (pixels). Synthesis needs roughly 20 bytes per output pixel of
/// transient memory (canvas, match field, pyramid) on top of the result itself, so larger
/// outputs fail with `TooLarge` regardless of the caller's `max_pixels`.
pub(crate) const MAX_OUTPUT_PIXELS: u64 = 64_000_000;

/// Margins to add on each side.
#[derive(Clone, Copy)]
pub(crate) struct Margins {
    pub left: u32,
    pub top: u32,
    pub right: u32,
    pub bottom: u32,
}

pub(crate) fn extend(
    img: &RgbaImage,
    m: Margins,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Err(EditError::Invalid("image is empty".into()));
    }
    if m.left > 2 * w || m.right > 2 * w || m.top > 2 * h || m.bottom > 2 * h {
        return Err(EditError::Invalid(
            "each margin must be at most twice the image side on its axis".into(),
        ));
    }
    let total_w = u64::from(w) + u64::from(m.left) + u64::from(m.right);
    let total_h = u64::from(h) + u64::from(m.top) + u64::from(m.bottom);
    ensure_fits(total_w, total_h, max_pixels.min(MAX_OUTPUT_PIXELS))?;
    if m.left + m.right + m.top + m.bottom == 0 {
        return Ok(EditOutput {
            image: img.clone(),
            notes: vec!["No margins requested; image unchanged.".into()],
        });
    }
    progress.check()?;

    let geom = Geom {
        sw: w,
        sh: h,
        l: m.left,
        t: m.top,
        r: m.right,
        b: m.bottom,
    };
    let opaque = is_opaque(img);
    let canvas = synthesize(img, geom, opaque, progress)?;
    let (cw, ch) = (geom.cw(), geom.ch());
    let mut canvas = canvas;
    if !opaque {
        canvas.par_iter_mut().for_each(|p| *p = unpremultiply(*p));
    }
    let mut image = RgbaImage::from_raw(cw, ch, canvas.into_flattened())
        .expect("canvas length matches dimensions");
    if !opaque {
        copy_original(&mut image, img, geom);
    }
    progress.report(1.0, "Extend");
    Ok(EditOutput {
        image,
        notes: vec![
            "Extend: content-aware fill from the image's own pixels (PatchMatch), not generative."
                .into(),
        ],
    })
}

/// Restores the exact original pixels inside the canvas.
fn copy_original(image: &mut RgbaImage, img: &RgbaImage, g: Geom) {
    let cw = g.cw() as usize;
    let (sw, l, t) = (g.sw as usize, g.l as usize, g.t as usize);
    let src = px(img);
    px_mut(image)
        .par_chunks_mut(cw)
        .enumerate()
        .skip(t)
        .take(g.sh as usize)
        .for_each(|(y, row)| {
            row[l..l + sw].copy_from_slice(&src[(y - t) * sw..(y - t + 1) * sw]);
        });
}

fn iterations(long_side: u32) -> u32 {
    match long_side {
        0..=512 => 6,
        513..=1536 => 5,
        _ => 4,
    }
}

/// Runs the pyramid and returns the full-resolution canvas (premultiplied when `!opaque`).
fn synthesize(
    img: &RgbaImage,
    geom: Geom,
    opaque: bool,
    progress: &Progress,
) -> Result<Vec<Px>, EditError> {
    let mut geoms = vec![geom];
    while let Some(last) = geoms.last().copied() {
        let next = last.halved();
        if last.cw().max(last.ch()) <= COARSEST_SIDE || next.sw.min(next.sh) < MIN_SOURCE {
            break;
        }
        geoms.push(next);
    }
    let levels = geoms.len();
    let mut sources: Vec<Cow<RgbaImage>> = vec![if opaque {
        Cow::Borrowed(img)
    } else {
        Cow::Owned(premultiplied(img))
    }];
    for _ in 1..levels {
        let next = downsample(&sources[sources.len() - 1]);
        sources.push(Cow::Owned(next));
    }
    let all_targets: Vec<Targets> = geoms.iter().map(|&g| Targets::new(g)).collect();
    let units: u64 = all_targets
        .iter()
        .map(|t| u64::from(iterations(t.geom.cw().max(t.geom.ch()))) * t.len() as u64)
        .sum();
    let work = Work::new(progress, units);

    let mut previous: Option<Vec<Match>> = None;
    let mut canvas = Vec::new();
    for level in (0..levels).rev() {
        let targets = &all_targets[level];
        let g = targets.geom;
        let long_side = g.cw().max(g.ch());
        let radius = patch_radius(&g);
        let field = Field {
            targets,
            source: px(&sources[level]),
            radius,
        };
        canvas = vec![[0u8; 4]; g.cw() as usize * g.ch() as usize];
        place_source(&mut canvas, &g, field.source);
        let stage = format!("Extend: level {} of {levels}", levels - level);
        let mut matches = match previous.take() {
            None => {
                replicate_edges(&mut canvas, targets, field.source);
                random_matches(targets, radius, level)
            }
            Some(coarse) => {
                let m = upsample_matches(&coarse, &all_targets[level + 1], targets, radius, level);
                vote(
                    &field,
                    &m,
                    &mut canvas,
                    radius.min(vote_radius(long_side)),
                    &work,
                )?;
                m
            }
        };
        for pass in 0..iterations(long_side) {
            let params = Pass {
                level,
                index: pass,
                max_jump: long_side.min(128) as i32,
                stage: &stage,
            };
            search_pass(&field, &canvas, &mut matches, &params, &work)?;
            vote(
                &field,
                &matches,
                &mut canvas,
                radius.min(vote_radius(long_side)),
                &work,
            )?;
        }
        previous = Some(matches);
    }
    feather_seam(&mut canvas, px(&sources[0]), geom);
    Ok(canvas)
}

/// Patch radius for a level: up to 3 (7x7), smaller when the source is tiny so that patch
/// centres can still reach most of it.
fn patch_radius(g: &Geom) -> i32 {
    let side = g.sw.min(g.sh);
    match side {
        0..=2 => 0,
        3..=11 => 1,
        12..=23 => 2,
        _ => MAX_RADIUS,
    }
}

fn vote_radius(long_side: u32) -> i32 {
    if long_side <= 512 { MAX_RADIUS } else { 1 }
}

/// Copies the source into its place inside the canvas.
fn place_source(canvas: &mut [Px], g: &Geom, source: &[Px]) {
    let cw = g.cw() as usize;
    let (sw, l, t) = (g.sw as usize, g.l as usize, g.t as usize);
    canvas
        .par_chunks_mut(cw)
        .enumerate()
        .skip(t)
        .take(g.sh as usize)
        .for_each(|(y, row)| {
            row[l..l + sw].copy_from_slice(&source[(y - t) * sw..(y - t + 1) * sw]);
        });
}

/// Initialises the margins with the nearest source edge colour.
fn replicate_edges(canvas: &mut [Px], targets: &Targets, source: &[Px]) {
    let g = targets.geom;
    let cw = g.cw() as usize;
    let (sw, sh) = (g.sw as usize, g.sh as usize);
    canvas.par_chunks_mut(cw).enumerate().for_each(|(y, row)| {
        let sy = y.saturating_sub(g.t as usize).min(sh - 1);
        for (xa, xb) in targets.spans(y as u32) {
            let (xa, xb) = (xa as usize, xb as usize);
            for (i, dst) in row[xa..xb].iter_mut().enumerate() {
                let sx = (xa + i).saturating_sub(g.l as usize).min(sw - 1);
                *dst = source[sy * sw + sx];
            }
        }
    });
}

/// Half-resolution copy by 2x2 averaging of (premultiplied) pixels; odd edges use what exists.
fn downsample(img: &RgbaImage) -> RgbaImage {
    let (w, h) = (img.width() as usize, img.height() as usize);
    let (ow, oh) = (w.div_ceil(2), h.div_ceil(2));
    let src = px(img);
    let mut out = blank(ow as u32, oh as u32);
    px_mut(&mut out)
        .par_chunks_mut(ow)
        .enumerate()
        .for_each(|(y, row)| {
            for (x, dst) in row.iter_mut().enumerate() {
                let mut sum = [0u32; 4];
                let mut n = 0;
                for yy in 2 * y..(2 * y + 2).min(h) {
                    for xx in 2 * x..(2 * x + 2).min(w) {
                        let p = src[yy * w + xx];
                        for c in 0..4 {
                            sum[c] += u32::from(p[c]);
                        }
                        n += 1;
                    }
                }
                *dst = sum.map(|s| ((s + n / 2) / n) as u8);
            }
        });
    out
}

/// Smooths a one-pixel-wide ring of colour offsets with a short box filter (ends replicated).
fn smooth(values: &[[f32; 4]]) -> Vec<[f32; 4]> {
    const HALF: i32 = 4;
    let n = values.len() as i32;
    (0..n)
        .map(|i| {
            let mut acc = [0f32; 4];
            for k in -HALF..=HALF {
                let v = values[(i + k).clamp(0, n - 1) as usize];
                for c in 0..4 {
                    acc[c] += v[c];
                }
            }
            acc.map(|a| a / (2 * HALF + 1) as f32)
        })
        .collect()
}

/// Hides the seam: the colour difference between the original edge and the first synthesised
/// ring is smoothed along the edge and blended out over [`SEAM`] pixels, so the fill meets the
/// original without a step. Original pixels are never modified.
fn feather_seam(canvas: &mut [Px], source: &[Px], g: Geom) {
    let (cw, ch) = (g.cw() as i32, g.ch() as i32);
    let (l, t, sw, sh) = (g.l as i32, g.t as i32, g.sw as i32, g.sh as i32);
    let delta = |x: i32, y: i32| -> [f32; 4] {
        let o = source[((y - t).clamp(0, sh - 1) * sw + (x - l).clamp(0, sw - 1)) as usize];
        let c = canvas[(y.clamp(0, ch - 1) * cw + x.clamp(0, cw - 1)) as usize];
        [0, 1, 2, 3].map(|i| f32::from(o[i]) - f32::from(c[i]))
    };
    let horizontal = |y: i32| smooth(&(l - 1..=l + sw).map(|x| delta(x, y)).collect::<Vec<_>>());
    let vertical = |x: i32| smooth(&(t..t + sh).map(|y| delta(x, y)).collect::<Vec<_>>());
    let top = (g.t > 0).then(|| horizontal(t - 1));
    let bottom = (g.b > 0).then(|| horizontal(t + sh));
    let left = (g.l > 0).then(|| vertical(l - 1));
    let right = (g.r > 0).then(|| vertical(l + sw));
    let at = |side: &Option<Vec<[f32; 4]>>, i: i32| {
        side.as_ref()
            .and_then(|v| v.get(i as usize))
            .copied()
            .unwrap_or([0.0; 4])
    };
    for y in (t - SEAM).max(0)..(t + sh + SEAM).min(ch) {
        for x in (l - SEAM).max(0)..(l + sw + SEAM).min(cw) {
            let dx = (l - x).max(x - (l + sw - 1)).max(0);
            let dy = (t - y).max(y - (t + sh - 1)).max(0);
            let d = dx.max(dy);
            if d == 0 || d > SEAM {
                continue;
            }
            let (ax, ay) = (x.clamp(l - 1, l + sw), y.clamp(t - 1, t + sh));
            let offset = if ay == t - 1 {
                at(&top, ax - (l - 1))
            } else if ay == t + sh {
                at(&bottom, ax - (l - 1))
            } else if ax == l - 1 {
                at(&left, ay - t)
            } else {
                at(&right, ay - t)
            };
            let weight = (SEAM + 1 - d) as f32 / SEAM as f32;
            let p = &mut canvas[(y * cw + x) as usize];
            for c in 0..4 {
                p[c] = (f32::from(p[c]) + weight * offset[c])
                    .round()
                    .clamp(0.0, 255.0) as u8;
            }
        }
    }
}
