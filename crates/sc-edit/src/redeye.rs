//! Red-eye correction inside user-provided circles.

use image::RgbaImage;

use crate::raster::{ensure_fits, px, px_mut};
use crate::{EditError, EditOutput, Progress, RedEye};

/// Smallest redness (R minus the larger of G and B) that counts as red-eye.
const MIN_REDNESS: i32 = 64;
/// Fraction of the strongest redness in the circle used as the detection threshold.
const RELATIVE_THRESHOLD: f32 = 0.5;
/// Brightness factor applied to corrected pixels.
const DARKEN: f32 = 0.85;
/// Feather passes (each a 3x3 box blur) on the correction mask.
const FEATHER_PASSES: usize = 2;
/// Most circles accepted in one edit.
const MAX_EYES: usize = 64;
/// Coordinates are clamped to this magnitude so integer conversions cannot overflow.
const COORD_LIMIT: f64 = 1e9;

pub(crate) fn red_eye(
    img: &RgbaImage,
    eyes: &[RedEye],
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    let (w, h) = img.dimensions();
    ensure_fits(u64::from(w), u64::from(h), max_pixels)?;
    let valid = |e: &RedEye| [e.x, e.y, e.radius].iter().all(|v| v.is_finite()) && e.radius > 0.0;
    if eyes.len() > MAX_EYES {
        return Err(EditError::Invalid(format!(
            "at most {MAX_EYES} red-eye circles per edit (got {})",
            eyes.len()
        )));
    }
    if !eyes.iter().all(valid) {
        return Err(EditError::Invalid(
            "red-eye circles need finite coordinates and a positive radius".into(),
        ));
    }
    let mut out = img.clone();
    let mut missed = 0;
    for eye in eyes {
        progress.check()?;
        let clamped = RedEye {
            x: eye.x.clamp(-COORD_LIMIT, COORD_LIMIT),
            y: eye.y.clamp(-COORD_LIMIT, COORD_LIMIT),
            radius: eye.radius.min(COORD_LIMIT),
        };
        if !fix_eye(&mut out, &clamped) {
            missed += 1;
        }
    }
    let mut notes = Vec::new();
    if missed == eyes.len() {
        notes.push("no red-eye found".to_string());
    } else if missed > 0 {
        notes.push(format!(
            "no red-eye found in {missed} of {} circles",
            eyes.len()
        ));
    }
    Ok(EditOutput { image: out, notes })
}

fn redness(p: [u8; 4]) -> i32 {
    i32::from(p[0]) - i32::from(p[1]).max(i32::from(p[2]))
}

/// Corrects one circle; returns false when no red pixels were found in it.
fn fix_eye(img: &mut RgbaImage, eye: &RedEye) -> bool {
    let (w, h) = (img.width() as i64, img.height() as i64);
    let x0 = ((eye.x - eye.radius).floor() as i64 - 2).clamp(0, w);
    let y0 = ((eye.y - eye.radius).floor() as i64 - 2).clamp(0, h);
    let x1 = ((eye.x + eye.radius).ceil() as i64 + 3).clamp(0, w);
    let y1 = ((eye.y + eye.radius).ceil() as i64 + 3).clamp(0, h);
    if x1 <= x0 || y1 <= y0 {
        return false;
    }
    let (bw, bh) = ((x1 - x0) as usize, (y1 - y0) as usize);
    let inside = |bx: usize, by: usize| {
        let dx = (x0 + bx as i64) as f64 + 0.5 - eye.x;
        let dy = (y0 + by as i64) as f64 + 0.5 - eye.y;
        dx * dx + dy * dy <= eye.radius * eye.radius
    };
    let src = px(img);
    let stride = w as usize;
    let at = |bx: usize, by: usize| src[(y0 as usize + by) * stride + x0 as usize + bx];

    let mut strongest = 0;
    for by in 0..bh {
        for bx in 0..bw {
            if inside(bx, by) {
                strongest = strongest.max(redness(at(bx, by)));
            }
        }
    }
    if strongest < MIN_REDNESS {
        return false;
    }
    let threshold = ((strongest as f32 * RELATIVE_THRESHOLD) as i32).max(MIN_REDNESS);
    let red: Vec<bool> = (0..bw * bh)
        .map(|i| inside(i % bw, i / bw) && redness(at(i % bw, i / bw)) >= threshold)
        .collect();
    let Some(component) = nearest_component(&red, bw, bh, (eye.x - x0 as f64, eye.y - y0 as f64))
    else {
        return false;
    };
    let mask = feathered(&component, bw, bh);

    let dst = px_mut(img);
    for by in 0..bh {
        for bx in 0..bw {
            let m = mask[by * bw + bx];
            if m <= 0.0 || !inside(bx, by) {
                continue;
            }
            let p = &mut dst[(y0 as usize + by) * stride + x0 as usize + bx];
            let gb = (f32::from(p[1]) + f32::from(p[2])) / 2.0;
            let fixed = [
                gb * DARKEN,
                f32::from(p[1]) * DARKEN,
                f32::from(p[2]) * DARKEN,
            ];
            for c in 0..3 {
                let v = f32::from(p[c]) * (1.0 - m) + fixed[c] * m;
                p[c] = v.round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    true
}

/// The 4-connected component of `red` whose closest pixel is nearest to `centre` (box coordinates).
fn nearest_component(red: &[bool], bw: usize, bh: usize, centre: (f64, f64)) -> Option<Vec<bool>> {
    let mut label = vec![0u32; bw * bh];
    let mut next = 0;
    let mut best: Option<(f64, u32)> = None;
    let mut stack = Vec::new();
    for start in 0..bw * bh {
        if !red[start] || label[start] != 0 {
            continue;
        }
        next += 1;
        label[start] = next;
        stack.push(start);
        let mut nearest = f64::MAX;
        while let Some(i) = stack.pop() {
            let (x, y) = (i % bw, i / bw);
            let d = (x as f64 + 0.5 - centre.0).hypot(y as f64 + 0.5 - centre.1);
            nearest = nearest.min(d);
            let mut visit = |j: usize| {
                if red[j] && label[j] == 0 {
                    label[j] = next;
                    stack.push(j);
                }
            };
            if x > 0 {
                visit(i - 1);
            }
            if x + 1 < bw {
                visit(i + 1);
            }
            if y > 0 {
                visit(i - bw);
            }
            if y + 1 < bh {
                visit(i + bw);
            }
        }
        if best.is_none_or(|(d, _)| nearest < d) {
            best = Some((nearest, next));
        }
    }
    let (_, chosen) = best?;
    Some(label.iter().map(|&l| l == chosen).collect())
}

/// The component dilated by one pixel and blurred into a soft 0..1 mask.
fn feathered(component: &[bool], bw: usize, bh: usize) -> Vec<f32> {
    let mut mask: Vec<f32> = component.iter().map(|&b| f32::from(u8::from(b))).collect();
    let dilated: Vec<f32> = (0..bw * bh)
        .map(|i| {
            let (x, y) = (i % bw, i / bw);
            let mut m = 0f32;
            for yy in y.saturating_sub(1)..=(y + 1).min(bh - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(bw - 1) {
                    m = m.max(mask[yy * bw + xx]);
                }
            }
            m
        })
        .collect();
    mask = dilated;
    for _ in 0..FEATHER_PASSES {
        mask = (0..bw * bh)
            .map(|i| {
                let (x, y) = (i % bw, i / bw);
                let mut sum = 0f32;
                for yy in y.saturating_sub(1)..=(y + 1).min(bh - 1) {
                    for xx in x.saturating_sub(1)..=(x + 1).min(bw - 1) {
                        sum += mask[yy * bw + xx];
                    }
                }
                sum / 9.0
            })
            .collect();
    }
    mask
}
