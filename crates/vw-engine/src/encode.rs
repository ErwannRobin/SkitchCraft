use crate::decode::{DecodeOptions, Raster, decode_file};
use crate::error::EngineError;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, RgbaImage};
use std::path::Path;

/// An encoded image with its mime type and pixel size.
#[derive(Debug, Clone)]
pub struct EncodedImage {
    /// Encoded file bytes.
    pub bytes: Vec<u8>,
    /// "image/jpeg" or "image/png".
    pub mime: &'static str,
    /// Pixel width.
    pub width: u32,
    /// Pixel height.
    pub height: u32,
}

/// Export encodings.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    /// Lossless PNG with alpha.
    Png,
    /// JPEG; alpha is flattened onto white.
    Jpeg {
        /// Quality 1..=100.
        quality: u8,
    },
}

/// Map a file extension to an export format.
pub fn export_format_for_path(path: &Path) -> Option<ExportFormat> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some(ExportFormat::Png),
        "jpg" | "jpeg" => Some(ExportFormat::Jpeg { quality: 90 }),
        _ => None,
    }
}

fn to_rgb_over_white(r: &Raster) -> Vec<u8> {
    let mut out = Vec::with_capacity(r.pixels.len() / 4 * 3);
    for p in r.pixels.chunks_exact(4) {
        let a = u32::from(p[3]);
        for &c in &p[..3] {
            out.push(((u32::from(c) * a + 255 * (255 - a) + 127) / 255) as u8);
        }
    }
    out
}

fn check_len(raster: &Raster) -> Result<(), EngineError> {
    if raster.pixels.len() as u64 != u64::from(raster.width) * u64::from(raster.height) * 4 {
        return Err(EngineError::Encode("raster size mismatch".into()));
    }
    Ok(())
}

fn encode_with_mime(
    raster: &Raster,
    format: ExportFormat,
) -> Result<(Vec<u8>, &'static str), EngineError> {
    check_len(raster)?;
    let mut out = Vec::new();
    let mime = match format {
        ExportFormat::Png => {
            PngEncoder::new(&mut out).write_image(
                &raster.pixels,
                raster.width,
                raster.height,
                ExtendedColorType::Rgba8,
            )?;
            "image/png"
        }
        ExportFormat::Jpeg { quality } => {
            JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100)).write_image(
                &to_rgb_over_white(raster),
                raster.width,
                raster.height,
                ExtendedColorType::Rgb8,
            )?;
            "image/jpeg"
        }
    };
    Ok((out, mime))
}

/// Encode a raster.
pub fn encode(raster: &Raster, format: ExportFormat) -> Result<Vec<u8>, EngineError> {
    Ok(encode_with_mime(raster, format)?.0)
}

/// Decode (orientation + color), fit inside `max_side` (never upscale), encode as JPEG q80, or PNG if it has alpha.
pub fn thumbnail(path: &Path, max_side: u32) -> Result<EncodedImage, EngineError> {
    let (raster, info, _) = decode_file(path, &DecodeOptions::default())?;
    let max_side = max_side.max(1);
    let (w, h) = (raster.width, raster.height);
    let scale = (f64::from(max_side) / f64::from(w.max(h))).min(1.0);
    let nw = ((f64::from(w) * scale).round() as u32).max(1);
    let nh = ((f64::from(h) * scale).round() as u32).max(1);
    let small = if (nw, nh) == (w, h) {
        raster
    } else {
        let img = RgbaImage::from_raw(w, h, raster.pixels)
            .ok_or_else(|| EngineError::Decode("raster size mismatch".into()))?;
        // Box filter is fast for big reductions; triangle keeps alpha edges sane.
        let resized = if info.has_alpha {
            image::imageops::resize(&img, nw, nh, FilterType::Triangle)
        } else {
            image::imageops::thumbnail(&img, nw, nh)
        };
        Raster {
            width: nw,
            height: nh,
            pixels: resized.into_raw(),
        }
    };
    let format = if info.has_alpha {
        ExportFormat::Png
    } else {
        ExportFormat::Jpeg { quality: 80 }
    };
    let (bytes, mime) = encode_with_mime(&small, format)?;
    Ok(EncodedImage {
        bytes,
        mime,
        width: small.width,
        height: small.height,
    })
}
