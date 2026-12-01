use crate::decode::{DecodeOptions, Raster, decode_file};
use crate::error::EngineError;
use image::codecs::bmp::BmpEncoder;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::tiff::TiffEncoder;
use image::codecs::webp::WebPEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, RgbaImage};
use rayon::prelude::*;
use std::collections::HashMap;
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
    /// Compressed PNG with alpha: at most 256 colours (exact when the picture has no more), in a palette.
    /// Much smaller for screenshots; photos may lose fine colour shades.
    PngCompressed,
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
        ExportFormat::PngCompressed => {
            encode_png_palette(raster, &mut out)?;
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

/// Most colours a PNG palette holds.
const PALETTE_MAX: usize = 256;

/// The exact colours of `px` (RGBA, alpha 0 counted as one colour), or `None` when there are more than 256.
fn exact_palette(px: &[[u8; 4]]) -> Option<Vec<[u8; 4]>> {
    let mut seen: HashMap<[u8; 4], ()> = HashMap::with_capacity(PALETTE_MAX + 1);
    let mut list = Vec::with_capacity(PALETTE_MAX);
    for p in px {
        if seen.insert(*p, ()).is_none() {
            if list.len() == PALETTE_MAX {
                return None;
            }
            list.push(*p);
        }
    }
    Some(list)
}

/// Share of the quantization error passed on to the neighbours: less than all of it keeps flat areas quiet.
const DITHER_STRENGTH: f32 = 0.75;

/// Palette index of every pixel, with Floyd–Steinberg dithering so gradients show no bands. Fully transparent
/// pixels neither take nor pass on any error.
fn dither_indices(
    px: &[[u8; 4]],
    w: usize,
    colors: &[[u8; 4]],
    nearest: impl Fn(&[u8]) -> usize,
) -> Vec<u8> {
    let mut out = vec![0u8; px.len()];
    let mut cur = vec![[0f32; 4]; w + 2];
    let mut next = vec![[0f32; 4]; w + 2];
    for (y, row) in px.chunks(w).enumerate() {
        for (x, p) in row.iter().enumerate() {
            let e = cur[x + 1];
            let want: [u8; 4] = if p[3] == 0 {
                [0; 4]
            } else {
                std::array::from_fn(|c| (f32::from(p[c]) + e[c]).round().clamp(0.0, 255.0) as u8)
            };
            let i = nearest(&want);
            out[y * w + x] = i as u8;
            if p[3] == 0 {
                continue;
            }
            let got = colors[i];
            for c in 0..4 {
                let d = (f32::from(want[c]) - f32::from(got[c])) * DITHER_STRENGTH;
                cur[x + 2][c] += d * 7.0 / 16.0;
                next[x][c] += d * 3.0 / 16.0;
                next[x + 1][c] += d * 5.0 / 16.0;
                next[x + 2][c] += d / 16.0;
            }
        }
        std::mem::swap(&mut cur, &mut next);
        next.fill([0.0; 4]);
    }
    out
}

/// Bits per index for a palette of `n` colours.
fn palette_depth(n: usize) -> (png::BitDepth, usize) {
    match n {
        0..=2 => (png::BitDepth::One, 1),
        3..=4 => (png::BitDepth::Two, 2),
        5..=16 => (png::BitDepth::Four, 4),
        _ => (png::BitDepth::Eight, 8),
    }
}

/// Writes `raster` as an indexed PNG of at most 256 colours, like pngquant / TinyPNG: the exact colours when
/// there are few enough, else a dithered NeuQuant palette (transparent pixels count as one colour).
fn encode_png_palette(raster: &Raster, out: &mut Vec<u8>) -> Result<(), EngineError> {
    let (w, h) = (raster.width as usize, raster.height as usize);
    // every fully transparent pixel is the same colour: no palette entry is spent on hidden RGB values
    let px: Vec<[u8; 4]> = raster
        .pixels
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| if p[3] == 0 { [0; 4] } else { *p })
        .collect();
    let (colors, indices): (Vec<[u8; 4]>, Vec<u8>) = match exact_palette(&px) {
        Some(colors) => {
            let at: HashMap<[u8; 4], u8> = colors
                .iter()
                .enumerate()
                .map(|(i, c)| (*c, i as u8))
                .collect();
            let idx = px.par_iter().map(|p| at[p]).collect();
            (colors, idx)
        }
        None => {
            // NeuQuant learns from one pixel in `samplefac` (1 = every pixel): bounded work on huge pictures
            let samplefac = (px.len() / 1_000_000).clamp(1, 30) as i32;
            let nq = color_quant::NeuQuant::new(samplefac, PALETTE_MAX, px.as_flattened());
            let colors: Vec<[u8; 4]> = nq.color_map_rgba().as_chunks::<4>().0.to_vec();
            let idx = dither_indices(&px, w, &colors, |p| nq.index_of(p));
            (colors, idx)
        }
    };
    // translucent entries first, so the tRNS chunk stops at the last of them
    let mut order: Vec<usize> = (0..colors.len()).collect();
    order.sort_by_key(|&i| colors[i][3] == 255);
    let mut remap = vec![0u8; colors.len()];
    for (new, &old) in order.iter().enumerate() {
        remap[old] = new as u8;
    }
    let palette: Vec<u8> = order
        .iter()
        .flat_map(|&i| colors[i][..3].to_vec())
        .collect();
    let trns: Vec<u8> = order
        .iter()
        .map(|&i| colors[i][3])
        .take_while(|&a| a < 255)
        .collect();
    let (depth, bits) = palette_depth(colors.len());
    let row_bytes = (w * bits).div_ceil(8);
    let mut data = vec![0u8; row_bytes * h];
    data.par_chunks_mut(row_bytes.max(1))
        .zip(indices.par_chunks(w.max(1)))
        .for_each(|(row, src)| {
            for (x, &i) in src.iter().enumerate() {
                let v = remap[usize::from(i)];
                let bit = x * bits;
                row[bit / 8] |= v << (8 - bits - bit % 8);
            }
        });
    let mut enc = png::Encoder::new(&mut *out, raster.width, raster.height);
    enc.set_color(png::ColorType::Indexed);
    enc.set_depth(depth);
    enc.set_palette(palette);
    if !trns.is_empty() {
        enc.set_trns(trns);
    }
    enc.set_compression(png::Compression::High);
    let mut writer = enc
        .write_header()
        .map_err(|e| EngineError::Encode(format!("png: {e}")))?;
    writer
        .write_image_data(&data)
        .map_err(|e| EngineError::Encode(format!("png: {e}")))?;
    writer
        .finish()
        .map_err(|e| EngineError::Encode(format!("png: {e}")))?;
    Ok(())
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

    fn decode_rgba(bytes: &[u8]) -> RgbaImage {
        image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
            .unwrap()
            .to_rgba8()
    }

    #[test]
    fn compressed_png_keeps_few_colours_exactly() {
        // a screenshot-like picture: 3 opaque colours, half-transparent and fully transparent pixels
        let (w, h) = (37, 11);
        let mut pixels = Vec::new();
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&match (x + y) % 5 {
                    0 => [255, 0, 0, 255],
                    1 => [0, 128, 255, 255],
                    2 => [10, 20, 30, 128],
                    3 => [200, 100, 50, 0],
                    _ => [255, 255, 255, 255],
                });
            }
        }
        let raster = Raster {
            width: w,
            height: h,
            pixels: pixels.clone(),
        };
        let small = encode(&raster, ExportFormat::PngCompressed).unwrap();
        let plain = encode(&raster, ExportFormat::Png).unwrap();
        assert!(
            small.len() < plain.len(),
            "{} >= {}",
            small.len(),
            plain.len()
        );
        let back = decode_rgba(&small);
        assert_eq!(back.dimensions(), (w, h));
        for (a, b) in back
            .as_raw()
            .as_chunks::<4>()
            .0
            .iter()
            .zip(pixels.as_chunks::<4>().0)
        {
            // a transparent pixel may come back with other hidden colour values
            if b[3] == 0 {
                assert_eq!(a[3], 0);
            } else {
                assert_eq!(a, b);
            }
        }
    }

    #[test]
    fn compressed_png_reduces_many_colours_to_a_palette() {
        let (w, h) = (300u32, 200u32);
        let mut pixels = Vec::new();
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&[
                    (x * 255 / w) as u8,
                    (y * 255 / h) as u8,
                    ((x + y) % 256) as u8,
                    255,
                ]);
            }
        }
        let raster = Raster {
            width: w,
            height: h,
            pixels: pixels.clone(),
        };
        let bytes = encode(&raster, ExportFormat::PngCompressed).unwrap();
        let info = png::Decoder::new(Cursor::new(&bytes))
            .read_info()
            .unwrap()
            .info()
            .clone();
        assert_eq!(info.color_type, png::ColorType::Indexed);
        assert!(info.palette.unwrap().len() <= 256 * 3);
        let back = decode_rgba(&bytes);
        let err: u64 = back
            .as_raw()
            .iter()
            .zip(&pixels)
            .map(|(a, b)| u64::from(a.abs_diff(*b)))
            .sum();
        // close to the original: a few levels per channel on average
        assert!(
            err / pixels.len() as u64 <= 8,
            "mean error {}",
            err / pixels.len() as u64
        );
    }

    #[test]
    fn palette_depth_follows_the_colour_count() {
        assert_eq!(palette_depth(1).1, 1);
        assert_eq!(palette_depth(4).1, 2);
        assert_eq!(palette_depth(16).1, 4);
        assert_eq!(palette_depth(17).1, 8);
        assert_eq!(palette_depth(256).1, 8);
    }
}
