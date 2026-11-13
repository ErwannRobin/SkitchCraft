//! Free-angle rotation ("straighten"): bilinear sampling on premultiplied alpha.

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Work, blank, ensure_fits, px, px_mut};
use crate::{AngleFill, EditError, EditOutput, Progress};

/// Output rows per parallel block.
const BLOCK: usize = 32;

/// Output size (normative; mirrored by `rotateAngleDims` in `app/src/edit/editDims.ts`).
/// Whole quarter turns in `degrees`, the rest staying within -45..=45 (a tie keeps the smaller turn).
pub(crate) fn quarter_turns(degrees: f64) -> f64 {
    let q = degrees / 90.0;
    if (q - q.trunc()).abs() == 0.5 {
        q.trunc()
    } else {
        q.round()
    }
}

/// Any angle works as whole quarter turns (which swap the sides) plus the rest, within -45..=45 degrees.
pub(crate) fn dims(w: u32, h: u32, degrees: f64, fill: AngleFill) -> (u64, u64) {
    let q = quarter_turns(degrees);
    let (w, h) = if (q as i64).rem_euclid(2) == 1 {
        (h, w)
    } else {
        (w, h)
    };
    let t = (degrees - q * 90.0).abs().to_radians();
    let (c, s) = (t.cos(), t.sin());
    let (wf, hf) = (f64::from(w), f64::from(h));
    match fill {
        AngleFill::Expand => (
            (wf * c + hf * s - 1e-6).ceil() as u64,
            (wf * s + hf * c - 1e-6).ceil() as u64,
        ),
        AngleFill::Crop => {
            let k = (wf / (wf * c + hf * s)).min(hf / (wf * s + hf * c));
            (
                (((k * wf + 1e-6).floor()) as u64).max(1),
                (((k * hf + 1e-6).floor()) as u64).max(1),
            )
        }
    }
}

pub(crate) fn rotate_angle(
    img: &RgbaImage,
    degrees: f32,
    fill: AngleFill,
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    if !degrees.is_finite() || degrees.abs() > 360.0 {
        return Err(EditError::Invalid(
            "the angle must be between -360 and 360 degrees".into(),
        ));
    }
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Err(EditError::Invalid("image is empty".into()));
    }
    let deg = f64::from(degrees);
    let (ow, oh) = dims(w, h, deg, fill);
    ensure_fits(ow, oh, max_pixels)?;
    if degrees == 0.0 {
        return Ok(EditOutput {
            image: img.clone(),
            notes: Vec::new(),
        });
    }
    let (ow, oh) = (ow as usize, oh as usize);
    let (wu, hu) = (w as usize, h as usize);
    let t = deg.to_radians();
    let (c, s) = (t.cos(), t.sin());
    let (cx, cy) = (wu as f64 / 2.0, hu as f64 / 2.0);
    let (ocx, ocy) = (ow as f64 / 2.0, oh as f64 / 2.0);
    let clamp_edges = fill == AngleFill::Crop;
    let src = px(img);
    let mut out = blank(ow as u32, oh as u32);
    let work = Work::new(progress, oh.div_ceil(BLOCK) as u64);
    px_mut(&mut out)
        .par_chunks_mut(ow * BLOCK)
        .enumerate()
        .try_for_each(|(block, rows)| {
            let y0 = block * BLOCK;
            for (r, row) in rows.chunks_exact_mut(ow).enumerate() {
                let dy = (y0 + r) as f64 + 0.5 - ocy;
                for (x, p) in row.iter_mut().enumerate() {
                    let dx = x as f64 + 0.5 - ocx;
                    // Inverse of x' = c*dx - s*dy, y' = s*dx + c*dy.
                    let u = c * dx + s * dy + cx - 0.5;
                    let v = -s * dx + c * dy + cy - 0.5;
                    *p = sample(src, (wu, hu), u, v, clamp_edges);
                }
            }
            work.advance(1, "Rotate")
        })?;
    Ok(EditOutput {
        image: out,
        notes: Vec::new(),
    })
}

/// Bilinear sample at texel coordinates `(u, v)` (texel centres at integers).
fn sample(src: &[[u8; 4]], (w, h): (usize, usize), u: f64, v: f64, clamp_edges: bool) -> [u8; 4] {
    let (u0, v0) = (u.floor(), v.floor());
    let (fu, fv) = ((u - u0) as f32, (v - v0) as f32);
    let (iu, iv) = (u0 as i64, v0 as i64);
    let mut acc = [0f32; 4];
    for (dj, wy) in [(0i64, 1.0 - fv), (1, fv)] {
        for (di, wx) in [(0i64, 1.0 - fu), (1, fu)] {
            let weight = wx * wy;
            if weight == 0.0 {
                continue;
            }
            let (mut x, mut y) = (iu + di, iv + dj);
            if clamp_edges {
                x = x.clamp(0, w as i64 - 1);
                y = y.clamp(0, h as i64 - 1);
            } else if x < 0 || y < 0 || x >= w as i64 || y >= h as i64 {
                continue;
            }
            let p = src[y as usize * w + x as usize];
            let a = f32::from(p[3]);
            acc[0] += weight * f32::from(p[0]) * a / 255.0;
            acc[1] += weight * f32::from(p[1]) * a / 255.0;
            acc[2] += weight * f32::from(p[2]) * a / 255.0;
            acc[3] += weight * a;
        }
    }
    let a = acc[3].clamp(0.0, 255.0);
    if a < 0.5 {
        return [0; 4];
    }
    let un = |c: f32| (c.clamp(0.0, a) * 255.0 / a).round().clamp(0.0, 255.0) as u8;
    [un(acc[0]), un(acc[1]), un(acc[2]), a.round() as u8]
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicBool;

    use image::Rgba;

    use super::*;
    use crate::{EditOp, apply};

    /// Same formula as `rotateAngleDims` in `app/src/edit/editDims.ts`.
    fn ts_dims(w: f64, h: f64, degrees: f64, fill: AngleFill) -> (u64, u64) {
        let q = quarter_turns(degrees);
        let (w, h) = if (q as i64).rem_euclid(2) == 1 {
            (h, w)
        } else {
            (w, h)
        };
        let t = (degrees - q * 90.0).abs() * std::f64::consts::PI / 180.0;
        let (c, s) = (t.cos(), t.sin());
        if fill == AngleFill::Expand {
            return (
                (w * c + h * s - 1e-6).ceil() as u64,
                (w * s + h * c - 1e-6).ceil() as u64,
            );
        }
        let k = (w / (w * c + h * s)).min(h / (w * s + h * c));
        (
            ((k * w + 1e-6).floor() as u64).max(1),
            ((k * h + 1e-6).floor() as u64).max(1),
        )
    }

    fn run(img: &RgbaImage, degrees: f32, fill: AngleFill) -> Result<RgbaImage, EditError> {
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        apply(
            img,
            &EditOp::RotateAngle { degrees, fill },
            1 << 28,
            &progress,
        )
        .map(|o| o.image)
    }

    fn opaque(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| Rgba([(x * 3) as u8, (y * 5) as u8, 90, 255]))
    }

    #[test]
    fn dims_match_ts_formula() {
        for (w, h) in [(100u32, 60u32), (64, 64), (333, 777), (5, 400), (1, 1)] {
            let img = opaque(w, h);
            for deg in [
                1.0f32, -1.0, 10.0, -10.0, 45.0, -45.0, 3.5, 0.0, 30.0, 60.0, -120.0, 135.0, 180.0,
            ] {
                for fill in [AngleFill::Crop, AngleFill::Expand] {
                    let out = run(&img, deg, fill).unwrap();
                    let (tw, th) = ts_dims(f64::from(w), f64::from(h), f64::from(deg), fill);
                    assert_eq!(
                        (u64::from(out.width()), u64::from(out.height())),
                        (tw, th),
                        "{w}x{h} {deg} {fill:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn crop_has_no_transparent_pixels() {
        let img = opaque(120, 80);
        for deg in [1.0f32, -7.5, 20.0, 45.0, -45.0] {
            let out = run(&img, deg, AngleFill::Crop).unwrap();
            assert!(out.pixels().all(|p| p[3] == 255), "{deg}");
        }
    }

    #[test]
    fn expand_has_transparent_corners_and_opaque_centre() {
        let out = run(&opaque(100, 100), 30.0, AngleFill::Expand).unwrap();
        assert_eq!(out.get_pixel(0, 0)[3], 0);
        let (cx, cy) = (out.width() / 2, out.height() / 2);
        assert_eq!(out.get_pixel(cx, cy)[3], 255);
    }

    #[test]
    fn rotates_clockwise_on_screen() {
        // Bright mark at the top-centre of the source moves to the right after a positive angle.
        let mut img = RgbaImage::from_pixel(101, 101, Rgba([0, 0, 0, 255]));
        for y in 2..8 {
            for x in 48..53 {
                img.put_pixel(x, y, Rgba([255, 255, 255, 255]));
            }
        }
        let out = run(&img, 45.0, AngleFill::Expand).unwrap();
        let (mut sx, mut n) = (0u64, 0u64);
        for (x, _, p) in out.enumerate_pixels() {
            if p[0] > 200 && p[3] == 255 {
                sx += u64::from(x);
                n += 1;
            }
        }
        assert!(n > 0);
        assert!(sx / n > u64::from(out.width() / 2), "mark moved left");
    }

    #[test]
    fn rejects_out_of_range() {
        let img = opaque(10, 10);
        assert!(matches!(
            run(&img, 360.5, AngleFill::Crop),
            Err(EditError::Invalid(_))
        ));
        assert!(matches!(
            run(&img, f32::NAN, AngleFill::Expand),
            Err(EditError::Invalid(_))
        ));
    }

    #[test]
    fn too_large_is_reported() {
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        let op = EditOp::RotateAngle {
            degrees: 45.0,
            fill: AngleFill::Expand,
        };
        assert!(matches!(
            apply(&opaque(100, 100), &op, 10_000, &progress),
            Err(EditError::TooLarge { .. })
        ));
    }
}
