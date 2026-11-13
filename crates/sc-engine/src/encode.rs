use crate::decode::{DecodeOptions, Raster, decode_file};
use crate::error::EngineError;
use image::codecs::bmp::BmpEncoder;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::tiff::TiffEncoder;
use image::codecs::webp::WebPEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, RgbaImage};
use std::io::Cursor;
use std::path::Path;
use std::sync::Mutex;

/// Serializes decodes of huge images made for thumbnails to bound peak memory.
static HUGE_DECODE: Mutex<()> = Mutex::new(());
/// The WebP format cannot store a side longer than this.
const WEBP_MAX_SIDE: u32 = 16383;
const HUGE_PIXELS: u64 = 1 << 26;

fn premultiply(px: &mut [u8]) {
    for p in px.as_chunks_mut::<4>().0 {
        let a = u32::from(p[3]);
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * a + 127) / 255) as u8;
        }
    }
}

fn unpremultiply(px: &mut [u8]) {
    for p in px.as_chunks_mut::<4>().0 {
        let a = u32::from(p[3]);
        if a == 0 {
            continue;
        }
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
        }
    }
}

/// An encoded image with its mime type and pixel size.
#[derive(Debug, Clone)]
pub struct EncodedImage {
    /// Encoded file bytes.
    pub bytes: Vec<u8>,
    /// MIME type of `bytes`.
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
    /// WebP with alpha: lossy at `quality` 1..=100, or lossless when `None`.
    Webp {
        /// Quality 1..=100 (lossy); `None` = lossless.
        quality: Option<u8>,
    },
    /// TIFF with alpha.
    Tiff,
    /// BMP; alpha is flattened onto white.
    Bmp,
}

/// Map a file extension to an export format.
pub fn export_format_for_path(path: &Path) -> Option<ExportFormat> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some(ExportFormat::Png),
        "jpg" | "jpeg" => Some(ExportFormat::Jpeg { quality: 90 }),
        "webp" => Some(ExportFormat::Webp { quality: Some(90) }),
        "tif" | "tiff" => Some(ExportFormat::Tiff),
        "bmp" => Some(ExportFormat::Bmp),
        _ => None,
    }
}

fn to_rgb_over_white(r: &Raster) -> Vec<u8> {
    let mut out = Vec::with_capacity(r.pixels.len() / 4 * 3);
    for p in r.pixels.as_chunks::<4>().0 {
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
    if matches!(format, ExportFormat::Webp { .. })
        && (raster.width > WEBP_MAX_SIDE || raster.height > WEBP_MAX_SIDE)
    {
        return Err(EngineError::Encode(format!(
            "WebP supports at most {WEBP_MAX_SIDE} px per side"
        )));
    }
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
        ExportFormat::Webp { quality: None } => {
            WebPEncoder::new_lossless(&mut out).write_image(
                &raster.pixels,
                raster.width,
                raster.height,
                ExtendedColorType::Rgba8,
            )?;
            "image/webp"
        }
        ExportFormat::Webp { quality: Some(q) } => {
            let memory = webp::Encoder::from_rgba(&raster.pixels, raster.width, raster.height)
                .encode_simple(false, f32::from(q.clamp(1, 100)))
                .map_err(|e| EngineError::Encode(format!("webp: {e:?}")))?;
            out.extend_from_slice(&memory);
            "image/webp"
        }
        ExportFormat::Tiff => {
            TiffEncoder::new(Cursor::new(&mut out)).write_image(
                &raster.pixels,
                raster.width,
                raster.height,
                ExtendedColorType::Rgba8,
            )?;
            "image/tiff"
        }
        ExportFormat::Bmp => {
            BmpEncoder::new(&mut out).write_image(
                &to_rgb_over_white(raster),
                raster.width,
                raster.height,
                ExtendedColorType::Rgb8,
            )?;
            "image/bmp"
        }
    };
    Ok((out, mime))
}

/// Encode a raster.
pub fn encode(raster: &Raster, format: ExportFormat) -> Result<Vec<u8>, EngineError> {
    Ok(encode_with_mime(raster, format)?.0)
}

/// Pixel size from the file header (ORA: the canvas in `stack.xml`); `None` when unreadable.
fn header_size(path: &Path) -> Option<(u32, u32)> {
    if crate::decode::is_ora_path(path) {
        sc_ora::canvas_size(path)
    } else {
        image::image_dimensions(path).ok()
    }
}

/// Decode (orientation + color), fit inside `max_side` (never upscale), encode as JPEG q80, or PNG if it has alpha.
pub fn thumbnail(path: &Path, max_side: u32) -> Result<EncodedImage, EngineError> {
    let huge = header_size(path).is_some_and(|(w, h)| u64::from(w) * u64::from(h) > HUGE_PIXELS);
    let _guard = huge.then(|| HUGE_DECODE.lock().unwrap_or_else(|e| e.into_inner()));
    let (raster, info, _) = decode_file(path, &DecodeOptions::default())?;
    let max_side = max_side.max(1);
    let (w, h) = (raster.width, raster.height);
    let scale = (f64::from(max_side) / f64::from(w.max(h))).min(1.0);
    let nw = ((f64::from(w) * scale).round() as u32).max(1);
    let nh = ((f64::from(h) * scale).round() as u32).max(1);
    let small = if (nw, nh) == (w, h) {
        raster
    } else {
        let mut pixels = raster.pixels;
        if info.has_alpha {
            premultiply(&mut pixels);
        }
        let img = RgbaImage::from_raw(w, h, pixels)
            .ok_or_else(|| EngineError::Decode("raster size mismatch".into()))?;
        // Box filter is fast for big reductions; triangle keeps alpha edges sane.
        let resized = if info.has_alpha {
            image::imageops::resize(&img, nw, nh, FilterType::Triangle)
        } else {
            image::imageops::thumbnail(&img, nw, nh)
        };
        let mut pixels = resized.into_raw();
        if info.has_alpha {
            unpremultiply(&mut pixels);
        }
        Raster {
            width: nw,
            height: nh,
            pixels,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn header_size_covers_ora_and_raster() {
        let dir = tempfile::tempdir().unwrap();
        let img = RgbaImage::new(7, 3);
        let png = dir.path().join("a.png");
        img.save(&png).unwrap();
        assert_eq!(header_size(&png), Some((7, 3)));
        let doc = sc_ora::Document {
            width: 7,
            height: 3,
            layers: vec![sc_ora::Layer {
                name: "Background".into(),
                x: 0,
                y: 0,
                opacity: 1.0,
                visible: true,
                blend: sc_ora::Blend::Normal,
                foreign_op: None,
                image: img,
            }],
        };
        let ora = dir.path().join("a.ora");
        sc_ora::write(&doc, &ora).unwrap();
        assert_eq!(header_size(&ora), Some((7, 3)));
        assert_eq!(header_size(&dir.path().join("missing.ora")), None);
    }
}
