//! Deterministic synthetic test images (photo-like: gradients, texture, noise, hard edges).

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ExtendedColorType, ImageEncoder};
use lcms2::{CIExyY, CIExyYTRIPLE, Profile, ToneCurve};
use rayon::prelude::*;
use std::path::{Path, PathBuf};

/// Files of the synthetic set.
pub struct SynthSet {
    /// Single images (big files, alpha PNG, P3 JPEG).
    pub images: Vec<PathBuf>,
    /// The folder of small JPEGs.
    pub folder: Vec<PathBuf>,
}

fn hash(x: u32, y: u32, seed: u32) -> u32 {
    let mut h =
        x.wrapping_mul(0x9E37_79B1) ^ y.wrapping_mul(0x85EB_CA77) ^ seed.wrapping_mul(0xC2B2_AE3D);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2C1B_3C6D);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297A_2D39);
    h ^ (h >> 15)
}

fn pixel(x: u32, y: u32, w: u32, h: u32, seed: u32) -> [u8; 3] {
    let u = x as f32 / w as f32;
    let v = y as f32 / h as f32;
    // Hard-edged blocks give edges; smooth waves give gradients; hash gives sensor-like noise.
    let cell = hash(x / 384, y / 256, seed);
    let tint = [
        (cell & 63) as f32,
        ((cell >> 6) & 63) as f32,
        ((cell >> 12) & 63) as f32,
    ];
    let wave = (u * 9.0 + v * 4.0).sin() * 40.0 + (u * 70.0).sin() * (v * 50.0).cos() * 12.0;
    let noise = (hash(x, y, seed ^ 0x55) & 15) as f32 - 7.5;
    let base = [60.0 + 120.0 * u, 70.0 + 110.0 * v, 190.0 - 100.0 * u * v];
    let mut out = [0u8; 3];
    for i in 0..3 {
        out[i] = (base[i] + wave + tint[i] * 0.8 + noise).clamp(0.0, 255.0) as u8;
    }
    out
}

fn rgb_buffer(w: u32, h: u32, seed: u32) -> Vec<u8> {
    let mut buf = vec![0u8; w as usize * h as usize * 3];
    buf.par_chunks_mut(w as usize * 3)
        .enumerate()
        .for_each(|(y, row)| {
            for (x, px) in row.as_chunks_mut::<3>().0.iter_mut().enumerate() {
                px.copy_from_slice(&pixel(x as u32, y as u32, w, h, seed));
            }
        });
    buf
}

fn atomic_write(
    path: &Path,
    write: impl FnOnce(std::fs::File) -> Result<(), String>,
) -> Result<(), String> {
    let tmp = path.with_extension("part");
    let f = std::fs::File::create(&tmp).map_err(|e| format!("create {}: {e}", tmp.display()))?;
    write(f)?;
    std::fs::rename(&tmp, path).map_err(|e| format!("rename {}: {e}", path.display()))
}

fn exists(path: &Path) -> bool {
    std::fs::metadata(path).is_ok_and(|m| m.len() > 0)
}

fn jpeg(path: &Path, w: u32, h: u32, seed: u32, icc: Option<Vec<u8>>) -> Result<(), String> {
    if exists(path) {
        return Ok(());
    }
    eprintln!("generating {} ({w}x{h})", path.display());
    let rgb = rgb_buffer(w, h, seed);
    atomic_write(path, |f| {
        let mut enc = JpegEncoder::new_with_quality(std::io::BufWriter::new(f), 88);
        if let Some(icc) = icc {
            enc.set_icc_profile(icc).map_err(|e| e.to_string())?;
        }
        enc.write_image(&rgb, w, h, ExtendedColorType::Rgb8)
            .map_err(|e| e.to_string())
    })
}

fn png_rgba(path: &Path, w: u32, h: u32) -> Result<(), String> {
    if exists(path) {
        return Ok(());
    }
    eprintln!("generating {} ({w}x{h})", path.display());
    let rgb = rgb_buffer(w, h, 7);
    let mut rgba = vec![0u8; w as usize * h as usize * 4];
    rgba.par_chunks_mut(w as usize * 4)
        .enumerate()
        .for_each(|(y, row)| {
            for (x, px) in row.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                let s = (y * w as usize + x) * 3;
                px[..3].copy_from_slice(&rgb[s..s + 3]);
                // Soft vignette alpha plus a fully transparent disc and a translucent band.
                let (dx, dy) = (x as f32 - w as f32 * 0.3, y as f32 - h as f32 * 0.5);
                let a = if dx * dx + dy * dy < (h as f32 * 0.2).powi(2) {
                    0.0
                } else if x as u32 / 200 % 7 == 3 {
                    0.5
                } else {
                    let (cx, cy) = (x as f32 / w as f32 - 0.5, y as f32 / h as f32 - 0.5);
                    (1.0 - (cx * cx + cy * cy) * 0.8).clamp(0.0, 1.0)
                };
                px[3] = (a * 255.0) as u8;
            }
        });
    atomic_write(path, |f| {
        PngEncoder::new_with_quality(
            std::io::BufWriter::new(f),
            CompressionType::Fast,
            FilterType::Sub,
        )
        .write_image(&rgba, w, h, ExtendedColorType::Rgba8)
        .map_err(|e| e.to_string())
    })
}

fn p3_icc() -> Result<Vec<u8>, String> {
    let d65 = CIExyY {
        x: 0.3127,
        y: 0.3290,
        Y: 1.0,
    };
    let prim = CIExyYTRIPLE {
        Red: CIExyY {
            x: 0.680,
            y: 0.320,
            Y: 1.0,
        },
        Green: CIExyY {
            x: 0.265,
            y: 0.690,
            Y: 1.0,
        },
        Blue: CIExyY {
            x: 0.150,
            y: 0.060,
            Y: 1.0,
        },
    };
    let curve =
        ToneCurve::new_parametric(4, &[2.4, 1.0 / 1.055, 0.055 / 1.055, 1.0 / 12.92, 0.04045])
            .map_err(|e| e.to_string())?;
    Profile::new_rgb(&d65, &prim, &[&curve, &curve, &curve])
        .and_then(|p| p.icc())
        .map_err(|e| e.to_string())
}

/// Create the synthetic set in `dir` if files are missing.
pub fn ensure(dir: &Path, quick: bool) -> Result<SynthSet, String> {
    let sub = dir.join(if quick { "quick" } else { "full" });
    let folder_dir = sub.join("folder");
    std::fs::create_dir_all(&folder_dir).map_err(|e| e.to_string())?;
    let mut images = Vec::new();
    let mut add = |name: String| {
        let p = sub.join(name);
        images.push(p.clone());
        p
    };
    jpeg(&add("jpeg_4000x3000.jpg".into()), 4000, 3000, 1, None)?;
    jpeg(&add("jpeg_8000x6000.jpg".into()), 8000, 6000, 2, None)?;
    let big = if quick { 10_000 } else { 14_142 };
    jpeg(&add(format!("jpeg_{big}x{big}.jpg")), big, big, 3, None)?;
    png_rgba(&add("png_rgba_6000x4000.png".into()), 6000, 4000)?;
    jpeg(
        &add("jpeg_p3_4000x3000.jpg".into()),
        4000,
        3000,
        4,
        Some(p3_icc()?),
    )?;

    let count: u32 = if quick { 40 } else { 100 };
    let folder: Vec<PathBuf> = (0..count)
        .map(|i| folder_dir.join(format!("img_{i:04}.jpg")))
        .collect();
    folder
        .par_iter()
        .enumerate()
        .try_for_each(|(i, p)| jpeg(p, 3000, 2000, 100 + i as u32, None))?;
    Ok(SynthSet { images, folder })
}
