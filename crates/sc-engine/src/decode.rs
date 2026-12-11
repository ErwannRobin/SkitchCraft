use crate::error::EngineError;
use crate::formats::{self, Pixels, Special};
use crate::svg;
use image::metadata::Orientation;
use image::{DynamicImage, ExtendedColorType, ImageDecoder, ImageFormat, ImageReader};
use lcms2::{Intent, PixelFormat, Profile, Transform};
use rayon::prelude::*;
use std::io::{BufRead, Cursor, Seek};
use std::path::Path;
use std::time::Instant;

/// Decode settings.
#[derive(Debug, Clone)]
pub struct DecodeOptions {
    /// Maximum `width * height` accepted (checked before decoding pixels).
    pub max_pixels: u64,
    /// Convert embedded ICC profiles to sRGB.
    pub color_manage: bool,
}

impl Default for DecodeOptions {
    fn default() -> Self {
        Self {
            max_pixels: 1 << 28,
            color_manage: true,
        }
    }
}

/// RGBA8, sRGB, straight alpha, tightly packed, orientation applied.
#[derive(Debug, Clone)]
pub struct Raster {
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
    /// `width * height * 4` bytes.
    pub pixels: Vec<u8>,
}

/// Facts about the source file.
#[derive(Debug, Clone)]
pub struct SourceInfo {
    /// "jpeg" | "png" | "webp" | "gif" | "bmp" | "tiff" | "ico" | "tga" | "exr" | "hdr" | "qoi" | "jxl" | "psd" | "xcf" |
    /// "heic" | "raw" | "svg" | "ora", or a video's extension.
    pub format: String,
    /// File size in bytes.
    pub file_size: u64,
    /// EXIF orientation 1..=8 (1 when absent).
    pub exif_orientation: u8,
    /// Embedded profile description, or "embedded".
    pub icc_profile: Option<String>,
    /// True when a color transform to sRGB was applied.
    pub color_converted: bool,
    /// Bits per channel of the source.
    pub source_bit_depth: u8,
    /// Whether the source has an alpha channel.
    pub has_alpha: bool,
}

/// Stage timings of a decode, in milliseconds.
#[derive(Debug, Clone, Copy, Default)]
pub struct DecodeTimings {
    /// Pixel decode and conversion to RGBA8.
    pub decode_ms: f64,
    /// EXIF orientation.
    pub orient_ms: f64,
    /// ICC conversion.
    pub color_ms: f64,
}

type Decoded = (Raster, SourceInfo, DecodeTimings);

/// Decode an image file to an oriented, sRGB RGBA8 raster.
pub fn decode_file(path: &Path, opts: &DecodeOptions) -> Result<Decoded, EngineError> {
    let file_size = std::fs::metadata(path)?.len();
    if is_ora_path(path) {
        return decode_ora(path, file_size, opts);
    }
    if svg::is_svg_path(path) {
        return decode_svg(&svg::read_file(path)?, file_size, opts);
    }
    if crate::video::is_annotatable_video(path) {
        return decode_video(path, file_size, opts);
    }
    match formats::special_of_path(path) {
        Some(Special::Jxl) => {
            let t = Instant::now();
            let px = formats::decode_jxl(&std::fs::read(path)?, opts.max_pixels)?;
            return Ok(finish(px, "jxl", file_size, ms(t), opts));
        }
        Some(Special::Psd) => {
            let t = Instant::now();
            let px = formats::decode_psd(&std::fs::read(path)?, opts.max_pixels)?;
            return Ok(finish(px, "psd", file_size, ms(t), opts));
        }
        Some(Special::Xcf) => {
            let t = Instant::now();
            let px = crate::xcf::decode_xcf(&std::fs::read(path)?, opts.max_pixels)?;
            return Ok(finish(px, "xcf", file_size, ms(t), opts));
        }
        Some(Special::Heif) => {
            let t = Instant::now();
            let px = formats::decode_os(path, opts.max_pixels)?;
            return Ok(finish(px, "heic", file_size, ms(t), opts));
        }
        Some(Special::Raw) => {
            let t = Instant::now();
            // The system's RAW development first; else the preview the camera embedded.
            let px = match formats::decode_os(path, opts.max_pixels) {
                Ok(px) => px,
                Err(_) => formats::decode_raw_preview(&std::fs::read(path)?, opts.max_pixels)?,
            };
            return Ok(finish(px, "raw", file_size, ms(t), opts));
        }
        None => {}
    }
    let reader = ImageReader::open(path)?.with_guessed_format()?;
    decode_reader(reader, file_size, opts)
}

/// Decode an in-memory encoded image.
pub fn decode_bytes(bytes: &[u8], opts: &DecodeOptions) -> Result<Decoded, EngineError> {
    if svg::looks_like_svg(bytes) {
        return decode_svg(bytes, bytes.len() as u64, opts);
    }
    let size = bytes.len() as u64;
    match formats::special_of_bytes(bytes) {
        Some(Special::Jxl) => {
            let t = Instant::now();
            let px = formats::decode_jxl(bytes, opts.max_pixels)?;
            return Ok(finish(px, "jxl", size, ms(t), opts));
        }
        Some(Special::Psd) => {
            let t = Instant::now();
            let px = formats::decode_psd(bytes, opts.max_pixels)?;
            return Ok(finish(px, "psd", size, ms(t), opts));
        }
        Some(Special::Xcf) => {
            let t = Instant::now();
            let px = crate::xcf::decode_xcf(bytes, opts.max_pixels)?;
            return Ok(finish(px, "xcf", size, ms(t), opts));
        }
        Some(Special::Heif | Special::Raw) => {
            return Err(EngineError::Unsupported(
                "HEIC pictures open from a file, not from memory".into(),
            ));
        }
        None => {}
    }
    let reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    decode_reader(reader, bytes.len() as u64, opts)
}

/// True for `.ora` paths (case-insensitive).
pub(crate) fn is_ora_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("ora"))
}

/// Limits for reading an `.ora` under `opts`: the canvas follows `max_pixels`,
/// the inflate budget is a few times the largest raw canvas.
fn ora_limits(opts: &DecodeOptions) -> sc_ora::Limits {
    sc_ora::Limits {
        max_canvas_pixels: opts.max_pixels,
        max_uncompressed_bytes: opts.max_pixels.saturating_mul(8).clamp(64 << 20, 4 << 30),
        ..sc_ora::Limits::default()
    }
}

/// Decodes the flattened image of an OpenRaster file.
fn decode_ora(path: &Path, file_size: u64, opts: &DecodeOptions) -> Result<Decoded, EngineError> {
    let t = Instant::now();
    let img = sc_ora::read_merged(path, &ora_limits(opts)).map_err(|e| match e {
        sc_ora::OraError::Io(io) => EngineError::Io(io),
        other => EngineError::Decode(format!("ora: {other}")),
    })?;
    let (width, height) = img.dimensions();
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > opts.max_pixels {
        return Err(EngineError::TooLarge {
            width,
            height,
            max_pixels: opts.max_pixels,
        });
    }
    Ok((
        Raster {
            width,
            height,
            pixels: img.into_raw(),
        },
        SourceInfo {
            format: "ora".to_string(),
            file_size,
            exif_orientation: 1,
            icc_profile: None,
            color_converted: false,
            source_bit_depth: 8,
            has_alpha: true,
        },
        DecodeTimings {
            decode_ms: ms(t),
            ..DecodeTimings::default()
        },
    ))
}

/// The poster (first, upright frame) of an MP4 / M4V / MOV: what the annotation workspace shows as the picture.
fn decode_video(path: &Path, file_size: u64, opts: &DecodeOptions) -> Result<Decoded, EngineError> {
    let t = Instant::now();
    let img = crate::video::video_poster(path)?;
    let (width, height) = img.dimensions();
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > opts.max_pixels {
        return Err(EngineError::TooLarge {
            width,
            height,
            max_pixels: opts.max_pixels,
        });
    }
    let format = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp4")
        .to_ascii_lowercase();
    Ok((
        Raster {
            width,
            height,
            pixels: img.into_raw(),
        },
        SourceInfo {
            format,
            file_size,
            exif_orientation: 1,
            icc_profile: None,
            color_converted: false,
            source_bit_depth: 8,
            has_alpha: false,
        },
        DecodeTimings {
            decode_ms: ms(t),
            ..DecodeTimings::default()
        },
    ))
}

fn decode_svg(bytes: &[u8], file_size: u64, opts: &DecodeOptions) -> Result<Decoded, EngineError> {
    let t = Instant::now();
    let raster = svg::render(bytes, opts)?;
    Ok((
        raster,
        SourceInfo {
            format: "svg".to_string(),
            file_size,
            exif_orientation: 1,
            icc_profile: None,
            color_converted: false,
            source_bit_depth: 8,
            has_alpha: true,
        },
        DecodeTimings {
            decode_ms: ms(t),
            ..DecodeTimings::default()
        },
    ))
}

fn format_name(f: ImageFormat) -> Option<&'static str> {
    Some(match f {
        ImageFormat::Jpeg => "jpeg",
        ImageFormat::Png => "png",
        ImageFormat::WebP => "webp",
        ImageFormat::Gif => "gif",
        ImageFormat::Bmp => "bmp",
        ImageFormat::Tiff => "tiff",
        ImageFormat::Ico => "ico",
        ImageFormat::Tga => "tga",
        ImageFormat::OpenExr => "exr",
        ImageFormat::Hdr => "hdr",
        ImageFormat::Qoi => "qoi",
        _ => return None,
    })
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

fn decode_reader<R: BufRead + Seek>(
    mut reader: ImageReader<R>,
    file_size: u64,
    opts: &DecodeOptions,
) -> Result<Decoded, EngineError> {
    let format = reader
        .format()
        .ok_or_else(|| EngineError::Unsupported("unrecognized image format".into()))?;
    let format_name = format_name(format)
        .ok_or_else(|| EngineError::Unsupported(format!("{format:?} is not supported")))?;
    // We enforce our own pixel cap; lift the crate's 512 MB allocation cap.
    reader.no_limits();
    let mut decoder = reader.into_decoder()?;
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > opts.max_pixels {
        return Err(EngineError::TooLarge {
            width,
            height,
            max_pixels: opts.max_pixels,
        });
    }
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let icc = decoder.icc_profile().ok().flatten();
    let original = decoder.original_color_type();
    let channels = u16::from(original.channel_count()).max(1);
    let source_bit_depth = (original.bits_per_pixel() / channels).clamp(1, 255) as u8;
    let has_alpha = decoder.color_type().has_alpha()
        || matches!(
            original,
            ExtendedColorType::La8
                | ExtendedColorType::La16
                | ExtendedColorType::Rgba8
                | ExtendedColorType::Rgba16
                | ExtendedColorType::Bgra8
        );

    let t = Instant::now();
    let dynimg = DynamicImage::from_decoder(decoder)?;
    // OpenEXR and Radiance HDR hold scene-linear light: they need the sRGB curve, not a plain rescale.
    let rgba = if matches!(format, ImageFormat::OpenExr | ImageFormat::Hdr) {
        formats::linear_to_srgb8(dynimg)
    } else {
        dynimg.into_rgba8()
    };
    let decode_ms = ms(t);

    let t = Instant::now();
    let exif_orientation = orientation.to_exif();
    let oriented = apply_exif(DynamicImage::ImageRgba8(rgba), exif_orientation).into_rgba8();
    let orient_ms = ms(t);

    let (w, h) = oriented.dimensions();
    let mut pixels = oriented.into_raw();

    let t = Instant::now();
    let mut icc_name = None;
    let mut color_converted = false;
    if let Some(data) = &icc {
        icc_name = Some("embedded".to_string());
        if let Ok(profile) = Profile::new_icc(data) {
            let desc = profile.info(lcms2::InfoType::Description, lcms2::Locale::none());
            if let Some(d) = &desc {
                icc_name = Some(d.clone());
            }
            if opts.color_manage
                && profile.color_space() == lcms2::ColorSpaceSignature::RgbData
                && !is_identity_to_srgb(&profile)
            {
                color_converted = convert_to_srgb(data, &mut pixels);
            }
        }
    }
    let color_ms = ms(t);

    Ok((
        Raster {
            width: w,
            height: h,
            pixels,
        },
        SourceInfo {
            format: format_name.to_string(),
            file_size,
            exif_orientation,
            icc_profile: icc_name,
            color_converted,
            source_bit_depth,
            has_alpha,
        },
        DecodeTimings {
            decode_ms,
            orient_ms,
            color_ms,
        },
    ))
}

/// Orientation and colour management of pixels from [`formats`]; same steps as [`decode_reader`].
fn finish(
    px: Pixels,
    format: &str,
    file_size: u64,
    decode_ms: f64,
    opts: &DecodeOptions,
) -> Decoded {
    let t = Instant::now();
    let oriented = apply_exif(DynamicImage::ImageRgba8(px.image), px.orientation).into_rgba8();
    let orient_ms = ms(t);
    let (width, height) = oriented.dimensions();
    let mut pixels = oriented.into_raw();

    let t = Instant::now();
    let mut icc_name = None;
    let mut color_converted = px.color_converted;
    if let Some(data) = &px.icc {
        icc_name = Some("embedded".to_string());
        if let Ok(profile) = Profile::new_icc(data) {
            if let Some(d) = profile.info(lcms2::InfoType::Description, lcms2::Locale::none()) {
                icc_name = Some(d);
            }
            if opts.color_manage
                && profile.color_space() == lcms2::ColorSpaceSignature::RgbData
                && !is_identity_to_srgb(&profile)
            {
                color_converted |= convert_to_srgb(data, &mut pixels);
            }
        }
    }
    let color_ms = ms(t);
    (
        Raster {
            width,
            height,
            pixels,
        },
        SourceInfo {
            format: format.to_string(),
            file_size,
            exif_orientation: px.orientation,
            icc_profile: icc_name,
            color_converted,
            source_bit_depth: px.bit_depth,
            has_alpha: px.has_alpha,
        },
        DecodeTimings {
            decode_ms,
            orient_ms,
            color_ms,
        },
    )
}

/// Apply an EXIF orientation value (1..=8; others are a no-op).
pub(crate) fn apply_exif(mut img: DynamicImage, exif: u8) -> DynamicImage {
    if let Some(o) = Orientation::from_exif(exif) {
        img.apply_orientation(o);
    }
    img
}

/// True when `profile` -> sRGB leaves a probe set (primaries, secondaries, greys) within +-1.
fn is_identity_to_srgb(profile: &Profile) -> bool {
    let Ok(t) = Transform::<[u8; 4], [u8; 4]>::new(
        profile,
        PixelFormat::RGBA_8,
        &Profile::new_srgb(),
        PixelFormat::RGBA_8,
        Intent::Perceptual,
    ) else {
        return false;
    };
    let mut probe: Vec<[u8; 4]> = Vec::new();
    for bits in 0u8..8 {
        let c = |m: u8| if bits & m != 0 { 255 } else { 0 };
        probe.push([c(1), c(2), c(4), 255]);
    }
    for g in [16u8, 32, 64, 96, 128, 160, 192, 224] {
        probe.push([g, g, g, 255]);
    }
    for c in [
        [200u8, 60, 60],
        [60, 200, 60],
        [60, 60, 200],
        [128, 64, 192],
    ] {
        probe.push([c[0], c[1], c[2], 255]);
    }
    let mut out = vec![[0u8; 4]; probe.len()];
    t.transform_pixels(&probe, &mut out);
    probe
        .iter()
        .zip(&out)
        .all(|(i, o)| i[..3].iter().zip(&o[..3]).all(|(a, b)| a.abs_diff(*b) <= 1))
}

/// Convert RGBA8 pixels from the ICC profile `icc` to sRGB in place, preserving alpha.
/// Returns false when the transform cannot be built.
pub(crate) fn convert_to_srgb(icc: &[u8], pixels: &mut [u8]) -> bool {
    const CHUNK_PIXELS: usize = 1 << 16;
    // Profiles and transforms are not Sync, so each rayon worker builds its own from the bytes.
    let build = || {
        let src = Profile::new_icc(icc).ok()?;
        let srgb = Profile::new_srgb();
        Transform::<[u8; 4], [u8; 4]>::new(
            &src,
            PixelFormat::RGBA_8,
            &srgb,
            PixelFormat::RGBA_8,
            Intent::Perceptual,
        )
        .ok()
    };
    if build().is_none() {
        return false;
    }
    pixels.par_chunks_mut(CHUNK_PIXELS * 4).for_each_init(
        || (build(), Vec::<[u8; 4]>::new()),
        |(transform, scratch), chunk| {
            let Some(transform) = transform else { return };
            let px: &mut [[u8; 4]] = bytemuck::cast_slice_mut(chunk);
            scratch.clear();
            scratch.extend_from_slice(px);
            transform.transform_pixels(scratch, px);
            for (dst, src) in px.iter_mut().zip(scratch.iter()) {
                dst[3] = src[3];
            }
        },
    );
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::RgbaImage;

    #[test]
    fn exif_orientation_mapping() {
        let (w, h) = (2u32, 3u32);
        let mut src = RgbaImage::new(w, h);
        for y in 0..h {
            for x in 0..w {
                src.put_pixel(x, y, image::Rgba([x as u8, y as u8, 0, 255]));
            }
        }
        // (dst width, dst height, map (x,y) -> (x',y')) per EXIF value.
        type Map = Box<dyn Fn(u32, u32) -> (u32, u32)>;
        let cases: Vec<(u8, u32, u32, Map)> = vec![
            (1, 2, 3, Box::new(|x, y| (x, y))),
            (2, 2, 3, Box::new(|x, y| (1 - x, y))),
            (3, 2, 3, Box::new(|x, y| (1 - x, 2 - y))),
            (4, 2, 3, Box::new(|x, y| (x, 2 - y))),
            (5, 3, 2, Box::new(|x, y| (y, x))),
            (6, 3, 2, Box::new(|x, y| (2 - y, x))),
            (7, 3, 2, Box::new(|x, y| (2 - y, 1 - x))),
            (8, 3, 2, Box::new(|x, y| (y, 1 - x))),
        ];
        for (exif, dw, dh, map) in cases {
            let out = apply_exif(DynamicImage::ImageRgba8(src.clone()), exif).into_rgba8();
            assert_eq!(out.dimensions(), (dw, dh), "exif {exif}");
            for y in 0..h {
                for x in 0..w {
                    let (nx, ny) = map(x, y);
                    assert_eq!(
                        out.get_pixel(nx, ny).0[..2],
                        [x as u8, y as u8],
                        "exif {exif} ({x},{y})"
                    );
                }
            }
        }
    }

    #[test]
    fn decodes_ora_through_merged_image() {
        let mut img = RgbaImage::new(4, 3);
        for (i, p) in img.pixels_mut().enumerate() {
            *p = image::Rgba([i as u8 * 10, 20, 30, 255]);
        }
        let doc = sc_ora::Document {
            width: 4,
            height: 3,
            layers: vec![sc_ora::Layer {
                name: "Background".into(),
                x: 0,
                y: 0,
                opacity: 1.0,
                visible: true,
                blend: sc_ora::Blend::Normal,
                foreign_op: None,
                image: img.clone(),
            }],
        };
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.ora");
        sc_ora::write(&doc, &path).unwrap();
        let (raster, info, _) = decode_file(&path, &DecodeOptions::default()).unwrap();
        assert_eq!((raster.width, raster.height), (4, 3));
        assert_eq!(raster.pixels, img.into_raw());
        assert_eq!(info.format, "ora");
        assert!(info.has_alpha);
        let small = DecodeOptions {
            max_pixels: 8,
            ..DecodeOptions::default()
        };
        assert!(matches!(
            decode_file(&path, &small),
            Err(EngineError::TooLarge { .. } | EngineError::Decode(_))
        ));
    }
}
