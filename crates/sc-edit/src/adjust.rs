//! Colour adjustments (exposure, temperature, brightness, contrast, saturation).
//! Normative formulas: `docs/p0-completion.md`, "Adjustments".

use image::RgbaImage;
use rayon::prelude::*;

use crate::raster::{Work, blank, ensure_fits, px, px_mut};
use crate::{EditError, EditOutput, Progress};

/// Rows per parallel block.
const BLOCK: usize = 64;

/// sRGB (IEC 61966-2-1) to linear light.
fn srgb_to_linear(c: f32) -> f32 {
    if c <= 0.040_45 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Linear light to sRGB (IEC 61966-2-1).
fn linear_to_srgb(l: f32) -> f32 {
    if l <= 0.003_130_8 {
        l * 12.92
    } else {
        1.055 * l.powf(1.0 / 2.4) - 0.055
    }
}

/// Per-channel curve for exposure, temperature gain `temp_gain`, brightness and contrast.
fn channel_lut(exposure: f32, temp_gain: f32, brightness: f32, contrast: f32) -> [f32; 256] {
    let gain = 2f32.powf(exposure / 50.0) * temp_gain;
    let gamma = 2f32.powf(-brightness / 100.0);
    let slope = 2f32.powf(contrast / 50.0);
    let mut lut = [0f32; 256];
    for (i, out) in lut.iter_mut().enumerate() {
        let mut c = i as f32 / 255.0;
        if exposure != 0.0 || temp_gain != 1.0 {
            c = linear_to_srgb((srgb_to_linear(c) * gain).clamp(0.0, 1.0));
        }
        if brightness != 0.0 {
            c = c.powf(gamma);
        }
        if contrast != 0.0 {
            c = ((c - 0.5) * slope + 0.5).clamp(0.0, 1.0);
        }
        *out = c.clamp(0.0, 1.0);
    }
    lut
}

fn to_u8(v: f32) -> u8 {
    (v * 255.0).round().clamp(0.0, 255.0) as u8
}

pub(crate) fn adjust(
    img: &RgbaImage,
    values: [f32; 5],
    max_pixels: u64,
    progress: &Progress,
) -> Result<EditOutput, EditError> {
    let [exposure, temperature, brightness, contrast, saturation] = values;
    if values
        .iter()
        .any(|v| !v.is_finite() || !(-100.0..=100.0).contains(v))
    {
        return Err(EditError::Invalid(
            "adjustments must be between -100 and 100".into(),
        ));
    }
    let (w, h) = img.dimensions();
    ensure_fits(u64::from(w), u64::from(h), max_pixels)?;
    if values.iter().all(|v| *v == 0.0) {
        return Ok(EditOutput {
            image: img.clone(),
            notes: Vec::new(),
        });
    }
    let t = 0.2 * temperature / 100.0;
    let lut_r = channel_lut(exposure, 1.0 + t, brightness, contrast);
    let lut_g = channel_lut(exposure, 1.0, brightness, contrast);
    let lut_b = channel_lut(exposure, 1.0 - t, brightness, contrast);
    let sat = 1.0 + saturation / 100.0;
    let (wu, hu) = (w as usize, h as usize);
    let mut out = blank(w, h);
    if wu == 0 || hu == 0 {
        return Ok(EditOutput {
            image: out,
            notes: Vec::new(),
        });
    }
    let src = px(img);
    let work = Work::new(progress, hu.div_ceil(BLOCK) as u64);
    px_mut(&mut out)
        .par_chunks_mut(wu * BLOCK)
        .zip(src.par_chunks(wu * BLOCK))
        .try_for_each(|(dst, src)| {
            for (d, s) in dst.iter_mut().zip(src) {
                let r = lut_r[usize::from(s[0])];
                let g = lut_g[usize::from(s[1])];
                let b = lut_b[usize::from(s[2])];
                *d = if saturation == 0.0 {
                    [to_u8(r), to_u8(g), to_u8(b), s[3]]
                } else {
                    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    let m = |c: f32| (y + (c - y) * sat).clamp(0.0, 1.0);
                    [to_u8(m(r)), to_u8(m(g)), to_u8(m(b)), s[3]]
                };
            }
            work.advance(1, "Adjust")
        })?;
    Ok(EditOutput {
        image: out,
        notes: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicBool;

    use image::Rgba;

    use super::*;
    use crate::{EditOp, apply};

    fn run(img: &RgbaImage, v: [f32; 5]) -> RgbaImage {
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        let op = EditOp::Adjust {
            exposure: v[0],
            temperature: v[1],
            brightness: v[2],
            contrast: v[3],
            saturation: v[4],
        };
        apply(img, &op, 1 << 28, &progress).unwrap().image
    }

    fn gradient() -> RgbaImage {
        RgbaImage::from_fn(16, 16, |x, y| {
            Rgba([
                (x * 16) as u8,
                (y * 16) as u8,
                ((x + y) * 8) as u8,
                (x * 16) as u8,
            ])
        })
    }

    fn one(c: [u8; 3]) -> RgbaImage {
        RgbaImage::from_pixel(1, 1, Rgba([c[0], c[1], c[2], 200]))
    }

    #[test]
    fn identity_is_exact_copy() {
        let img = gradient();
        assert_eq!(run(&img, [0.0; 5]), img);
    }

    #[test]
    fn alpha_unchanged() {
        let img = gradient();
        let out = run(&img, [30.0, -20.0, 10.0, 40.0, -50.0]);
        for (a, b) in img.pixels().zip(out.pixels()) {
            assert_eq!(a[3], b[3]);
        }
    }

    fn lum(p: &Rgba<u8>) -> f32 {
        0.2126 * f32::from(p[0]) + 0.7152 * f32::from(p[1]) + 0.0722 * f32::from(p[2])
    }

    #[test]
    fn exposure_brightness_monotonic_and_contrast_pivots() {
        let img = one([100, 120, 140]);
        for idx in [0usize, 2] {
            let mut prev = -1.0;
            for v in [-100.0, -50.0, 0.0, 50.0, 100.0] {
                let mut a = [0.0; 5];
                a[idx] = v;
                let l = lum(run(&img, a).get_pixel(0, 0));
                assert!(l > prev, "control {idx} at {v}: {l} <= {prev}");
                prev = l;
            }
        }
        let hi = one([140, 140, 140]);
        let lo = one([115, 115, 115]);
        let mut prev_hi = -1.0;
        let mut prev_lo = 256.0;
        for v in [-100.0, -50.0, 0.0, 50.0, 100.0] {
            let h = lum(run(&hi, [0.0, 0.0, 0.0, v, 0.0]).get_pixel(0, 0));
            let l = lum(run(&lo, [0.0, 0.0, 0.0, v, 0.0]).get_pixel(0, 0));
            assert!(h > prev_hi && l < prev_lo, "contrast {v}");
            prev_hi = h;
            prev_lo = l;
        }
    }

    #[test]
    fn temperature_warms_and_cools() {
        let img = one([128, 128, 128]);
        let warm = run(&img, [0.0, 60.0, 0.0, 0.0, 0.0]);
        let cool = run(&img, [0.0, -60.0, 0.0, 0.0, 0.0]);
        let (w, c) = (warm.get_pixel(0, 0), cool.get_pixel(0, 0));
        assert!(w[0] > 128 && w[2] < 128 && w[1] == 128);
        assert!(c[0] < 128 && c[2] > 128 && c[1] == 128);
    }

    #[test]
    fn saturation_monotonic_and_grey() {
        let img = one([200, 100, 50]);
        let spread = |p: &Rgba<u8>| i32::from(p[0]) - i32::from(p[2]);
        let mut prev = -1;
        for v in [-100.0, -50.0, 0.0, 50.0] {
            let s = spread(run(&img, [0.0, 0.0, 0.0, 0.0, v]).get_pixel(0, 0));
            assert!(s > prev, "saturation {v}");
            prev = s;
        }
        let grey = run(&img, [0.0, 0.0, 0.0, 0.0, -100.0]);
        let p = grey.get_pixel(0, 0);
        assert!(p[0].abs_diff(p[1]) <= 1 && p[1].abs_diff(p[2]) <= 1);
    }

    #[test]
    fn exposure_50_doubles_linear_light() {
        for v in [20u8, 40, 60, 80] {
            let out = run(&one([v, v, v]), [50.0, 0.0, 0.0, 0.0, 0.0]);
            let got = srgb_to_linear(f32::from(out.get_pixel(0, 0)[0]) / 255.0);
            let want = 2.0 * srgb_to_linear(f32::from(v) / 255.0);
            assert!((got - want).abs() / want < 0.04, "{v}: {got} vs {want}");
        }
    }

    #[test]
    fn black_and_white_fixed_by_brightness() {
        let out = run(
            &RgbaImage::from_fn(2, 1, |x, _| {
                let v = if x == 0 { 0 } else { 255 };
                Rgba([v, v, v, 255])
            }),
            [0.0, 0.0, 80.0, 0.0, 0.0],
        );
        assert_eq!(out.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert_eq!(out.get_pixel(1, 0).0, [255, 255, 255, 255]);
    }

    #[test]
    fn out_of_range_is_invalid() {
        let cancel = AtomicBool::new(false);
        let report = |_: f32, _: &str| {};
        let progress = Progress {
            report: &report,
            cancel: &cancel,
        };
        let op = EditOp::Adjust {
            exposure: 101.0,
            temperature: 0.0,
            brightness: 0.0,
            contrast: 0.0,
            saturation: 0.0,
        };
        assert!(matches!(
            apply(&gradient(), &op, 1 << 28, &progress),
            Err(EditError::Invalid(_))
        ));
    }
}
