//! Formats that do not go through `image`'s reader alone: JPEG XL, PSD, GIMP's XCF (in `xcf.rs`), HEIC / HEIF and
//! camera RAW,
//! plus the tone curve of the linear float formats (OpenEXR, Radiance HDR).

use crate::error::EngineError;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, RgbaImage};
use std::io::Cursor;
use std::path::Path;

/// HEIC / HEIF extensions: decoded by the system (`sc-oscodec`).
pub const HEIF_EXTENSIONS: &[&str] = &["heic", "heif", "hif"];

/// Camera RAW extensions: decoded by the system, else shown through their embedded JPEG preview.
pub const RAW_EXTENSIONS: &[&str] = &[
    "dng", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "raf", "orf", "rw2", "rwl",
    "pef", "srw", "x3f", "erf", "3fr", "fff", "iiq", "mos", "mef", "mrw", "kdc", "dcr",
];

/// What kind of special file a path or a byte string is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Special {
    Jxl,
    Psd,
    Xcf,
    Heif,
    Raw,
}

fn ext_lower(path: &Path) -> Option<String> {
    path.extension()?.to_str().map(str::to_ascii_lowercase)
}

/// True when `path`'s extension is one of `list`.
pub(crate) fn has_ext(path: &Path, list: &[&str]) -> bool {
    ext_lower(path).is_some_and(|e| list.contains(&e.as_str()))
}

/// The special kind of a file: RAW and HEIF by extension (RAW files look like TIFF), JPEG XL, PSD and XCF by content.
pub(crate) fn special_of_path(path: &Path) -> Option<Special> {
    if has_ext(path, RAW_EXTENSIONS) {
        return Some(Special::Raw);
    }
    if has_ext(path, HEIF_EXTENSIONS) {
        return Some(Special::Heif);
    }
    let mut head = [0u8; 32];
    let n = {
        use std::io::Read;
        let mut f = std::fs::File::open(path).ok()?;
        let mut n = 0;
        while n < head.len() {
            match f.read(&mut head[n..]) {
                Ok(0) | Err(_) => break,
                Ok(k) => n += k,
            }
        }
        n
    };
    special_of_bytes(&head[..n])
}

/// JPEG XL, PSD, XCF or HEIF from the first bytes of a file.
pub(crate) fn special_of_bytes(b: &[u8]) -> Option<Special> {
    const JXL_BOX: &[u8] = &[
        0, 0, 0, 0x0C, b'J', b'X', b'L', b' ', 0x0D, 0x0A, 0x87, 0x0A,
    ];
    if b.starts_with(&[0xFF, 0x0A]) || b.starts_with(JXL_BOX) {
        return Some(Special::Jxl);
    }
    if b.starts_with(b"8BPS") {
        return Some(Special::Psd);
    }
    if crate::xcf::is_xcf(b) {
        return Some(Special::Xcf);
    }
    if b.len() >= 12 && &b[4..8] == b"ftyp" {
        let brand = &b[8..12];
        // Not the generic "mif1" / "msf1": AVIF files use them too.
        if [b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis"]
            .iter()
            .any(|x| brand == *x)
        {
            return Some(Special::Heif);
        }
    }
    None
}

/// An oriented-later RGBA8 picture and what is known of its source.
pub(crate) struct Pixels {
    pub image: RgbaImage,
    /// EXIF orientation still to apply.
    pub orientation: u8,
    /// ICC profile of the pixels, when not sRGB.
    pub icc: Option<Vec<u8>>,
    pub color_converted: bool,
    pub bit_depth: u8,
    pub has_alpha: bool,
}

pub(crate) fn too_large(width: u32, height: u32, max_pixels: u64) -> Result<(), EngineError> {
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > max_pixels {
        return Err(EngineError::TooLarge {
            width,
            height,
            max_pixels,
        });
    }
    Ok(())
}

/// JPEG XL through jxl-oxide, rendered in sRGB (its orientation is already applied).
pub(crate) fn decode_jxl(bytes: &[u8], max_pixels: u64) -> Result<Pixels, EngineError> {
    use jxl_oxide::{EnumColourEncoding, JxlImage, RenderingIntent};
    let jxl_err =
        |e: Box<dyn std::error::Error + Send + Sync>| EngineError::Decode(format!("jxl: {e}"));
    let mut img = JxlImage::builder()
        .read(Cursor::new(bytes))
        .map_err(jxl_err)?;
    let (w, h) = (img.width(), img.height());
    too_large(w, h, max_pixels)?;
    let format = img.pixel_format();
    let has_alpha = format.has_alpha();
    let bit_depth = img
        .image_header()
        .metadata
        .bit_depth
        .bits_per_sample()
        .clamp(1, 255) as u8;
    img.request_color_encoding(EnumColourEncoding::srgb(RenderingIntent::Relative));
    let render = img.render_frame(0).map_err(jxl_err)?;
    let mut stream = render.stream();
    let channels = stream.channels() as usize;
    let mut buf = vec![0u8; w as usize * h as usize * channels];
    stream.write_to_buffer::<u8>(&mut buf);
    let rgba: Vec<u8> = match channels {
        1 => buf.iter().flat_map(|&l| [l, l, l, 255]).collect(),
        2 => buf
            .as_chunks::<2>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        3 => buf
            .as_chunks::<3>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        4 => buf,
        n => return Err(EngineError::Unsupported(format!("jxl with {n} channels"))),
    };
    let image = RgbaImage::from_raw(w, h, rgba)
        .ok_or_else(|| EngineError::Decode("jxl: short buffer".into()))?;
    Ok(Pixels {
        image,
        orientation: 1,
        icc: None,
        color_converted: true,
        bit_depth,
        has_alpha,
    })
}

/// Photoshop: the flattened composite stored beside the layers ("Maximize compatibility").
pub(crate) fn decode_psd(bytes: &[u8], max_pixels: u64) -> Result<Pixels, EngineError> {
    if bytes.len() < 26 || !bytes.starts_with(b"8BPS") {
        return Err(EngineError::Decode("psd: not a Photoshop file".into()));
    }
    let be16 = |i: usize| u16::from_be_bytes([bytes[i], bytes[i + 1]]);
    let be32 = |i: usize| u32::from_be_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
    if be16(4) == 2 {
        return Err(EngineError::Unsupported(
            "large Photoshop documents (.psb)".into(),
        ));
    }
    let (h, w, depth, mode) = (be32(14), be32(18), be16(22), be16(24));
    too_large(w, h, max_pixels)?;
    // The parser handles 8-bit RGB and greyscale; other modes would panic or give wrong colours.
    if depth != 8 || !matches!(mode, 1 | 3) {
        let what = match mode {
            4 => "CMYK",
            9 => "Lab",
            2 => "indexed",
            7 => "multichannel",
            _ if depth != 8 => "16- and 32-bit",
            _ => "this colour mode of",
        };
        return Err(EngineError::Unsupported(format!(
            "{what} Photoshop documents (save as 8-bit RGB)"
        )));
    }
    let channels = be16(12);
    if !psd_composite_complete(bytes, w, h, channels) {
        return Err(EngineError::Decode(
            "psd: the flattened image is missing or cut short".into(),
        ));
    }
    let parsed = std::panic::catch_unwind(|| {
        let psd = psd::Psd::from_bytes(bytes).map_err(|e| e.to_string())?;
        Ok::<_, String>(psd.rgba())
    })
    .map_err(|_| EngineError::Decode("psd: unreadable layer data".into()))?
    .map_err(|e| EngineError::Decode(format!("psd: {e}")))?;
    let image = RgbaImage::from_raw(w, h, parsed)
        .ok_or_else(|| EngineError::Decode("psd: short composite image".into()))?;
    let has_alpha = channels > if mode == 1 { 1 } else { 3 };
    Ok(Pixels {
        image,
        orientation: 1,
        icc: psd_icc(bytes),
        color_converted: false,
        bit_depth: 8,
        has_alpha,
    })
}

/// Whether the composite image section holds all its bytes: the parser pads a short file with black instead of failing.
fn psd_composite_complete(b: &[u8], w: u32, h: u32, channels: u16) -> bool {
    let be32 = |i: usize| -> Option<usize> {
        Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?) as usize)
    };
    let check = || -> Option<bool> {
        let mut i = 26usize;
        for _ in 0..3 {
            // colour mode data, image resources, layer and mask information
            i = i.checked_add(4)?.checked_add(be32(i)?)?;
        }
        let compression = u16::from_be_bytes(b.get(i..i + 2)?.try_into().ok()?);
        let data = b.len().checked_sub(i + 2)?;
        let rows = usize::from(channels) * h as usize;
        Some(match compression {
            0 => data >= rows * w as usize,
            // PackBits: a 2-byte length per row, then the rows.
            1 => {
                let counts = b.get(i + 2..i + 2 + rows * 2)?;
                let total: usize = counts
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|c| usize::from(u16::from_be_bytes(*c)))
                    .sum();
                data >= rows * 2 + total
            }
            _ => false,
        })
    };
    check().unwrap_or(false)
}

/// The ICC profile of a PSD (image resource 1039), if any.
fn psd_icc(b: &[u8]) -> Option<Vec<u8>> {
    let be32 = |i: usize| -> Option<usize> {
        Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?) as usize)
    };
    let mode_len = be32(26)?;
    let res_start = 30usize.checked_add(mode_len)?;
    let res_len = be32(res_start)?;
    let mut i = res_start + 4;
    let end = i.checked_add(res_len)?.min(b.len());
    while i + 12 <= end && b.get(i..i + 4)? == b"8BIM" {
        let id = u16::from_be_bytes([b[i + 4], b[i + 5]]);
        let name_len = usize::from(b[i + 6]);
        let mut j = i + 6 + (1 + name_len).next_multiple_of(2);
        let size = be32(j)?;
        j += 4;
        if id == 1039 {
            return b.get(j..j.checked_add(size)?).map(<[u8]>::to_vec);
        }
        i = j.checked_add(size.next_multiple_of(2))?;
    }
    None
}

/// HEIC / HEIF or RAW through the system codecs.
pub(crate) fn decode_os(path: &Path, max_pixels: u64) -> Result<Pixels, EngineError> {
    let img = sc_oscodec::decode(path, max_pixels).map_err(|e| match e {
        sc_oscodec::OsCodecError::Unavailable(m) => EngineError::Unsupported(m),
        sc_oscodec::OsCodecError::Decode(m) => EngineError::Decode(m),
        sc_oscodec::OsCodecError::TooLarge { width, height } => EngineError::TooLarge {
            width,
            height,
            max_pixels,
        },
    })?;
    let image = RgbaImage::from_raw(img.width, img.height, img.pixels)
        .ok_or_else(|| EngineError::Decode("short buffer from the system decoder".into()))?;
    Ok(Pixels {
        image,
        orientation: img.orientation,
        icc: img.icc,
        color_converted: img.color_converted,
        bit_depth: 8,
        has_alpha: img.has_alpha,
    })
}

/// Most JPEG start markers tried in a RAW file.
const MAX_PREVIEW_CANDIDATES: usize = 64;

/// The largest JPEG embedded in a camera RAW file: the preview the camera made (full size on most Canon and Nikon
/// bodies, smaller on others). Its orientation is the JPEG's own, else the RAW's TIFF orientation.
pub(crate) fn decode_raw_preview(bytes: &[u8], max_pixels: u64) -> Result<Pixels, EngineError> {
    let mut candidates: Vec<(u64, usize)> = bytes
        .windows(3)
        .enumerate()
        .filter(|(_, w)| *w == [0xFF, 0xD8, 0xFF])
        .take(MAX_PREVIEW_CANDIDATES * 4)
        .filter_map(|(at, _)| {
            let (w, h) = ImageReader::with_format(Cursor::new(&bytes[at..]), ImageFormat::Jpeg)
                .into_dimensions()
                .ok()?;
            (w > 0 && h > 0).then_some((u64::from(w) * u64::from(h), at))
        })
        .take(MAX_PREVIEW_CANDIDATES)
        .collect();
    candidates.sort_by_key(|c| std::cmp::Reverse(c.0));
    for (area, at) in candidates {
        if area > max_pixels {
            continue;
        }
        let Ok(mut decoder) =
            ImageReader::with_format(Cursor::new(&bytes[at..]), ImageFormat::Jpeg).into_decoder()
        else {
            continue;
        };
        let own = decoder.orientation().map(|o| o.to_exif()).unwrap_or(1);
        let icc = decoder.icc_profile().ok().flatten();
        let Ok(img) = DynamicImage::from_decoder(decoder) else {
            continue;
        };
        let orientation = if own != 1 {
            own
        } else {
            tiff_orientation(bytes).unwrap_or(1)
        };
        return Ok(Pixels {
            image: img.into_rgba8(),
            orientation,
            icc,
            color_converted: false,
            bit_depth: 8,
            has_alpha: false,
        });
    }
    Err(EngineError::Unsupported(
        "this RAW file has no preview this system can show".into(),
    ))
}

/// Orientation tag (274) of IFD0 of a TIFF-based RAW file (also Olympus "IIRO" and Panasonic "IIU").
fn tiff_orientation(b: &[u8]) -> Option<u8> {
    let le = match b.get(..2)? {
        b"II" => true,
        b"MM" => false,
        _ => return None,
    };
    let u16_at = |i: usize| -> Option<u16> {
        let s: [u8; 2] = b.get(i..i + 2)?.try_into().ok()?;
        Some(if le {
            u16::from_le_bytes(s)
        } else {
            u16::from_be_bytes(s)
        })
    };
    let u32_at = |i: usize| -> Option<u32> {
        let s: [u8; 4] = b.get(i..i + 4)?.try_into().ok()?;
        Some(if le {
            u32::from_le_bytes(s)
        } else {
            u32::from_be_bytes(s)
        })
    };
    let ifd = u32_at(4)? as usize;
    let count = usize::from(u16_at(ifd)?).min(512);
    (0..count)
        .find_map(|k| {
            let e = ifd + 2 + k * 12;
            (u16_at(e)? == 274).then(|| u16_at(e + 8))?
        })
        .and_then(|o| u8::try_from(o).ok())
        .filter(|o| (1..=8).contains(o))
}

/// Scene-linear float pixels (OpenEXR, Radiance HDR) to sRGB RGBA8: clipped at 1.0, then the sRGB transfer curve.
pub(crate) fn linear_to_srgb8(img: DynamicImage) -> RgbaImage {
    fn encode(v: f32) -> u8 {
        let v = if v.is_finite() {
            v.clamp(0.0, 1.0)
        } else {
            0.0
        };
        let s = if v <= 0.003_130_8 {
            v * 12.92
        } else {
            1.055 * v.powf(1.0 / 2.4) - 0.055
        };
        (s * 255.0).round() as u8
    }
    let f = img.into_rgba32f();
    let (w, h) = f.dimensions();
    let px = f
        .into_raw()
        .as_chunks::<4>()
        .0
        .iter()
        .flat_map(|p| {
            let a = if p[3].is_finite() {
                p[3].clamp(0.0, 1.0)
            } else {
                1.0
            };
            [
                encode(p[0]),
                encode(p[1]),
                encode(p[2]),
                (a * 255.0).round() as u8,
            ]
        })
        .collect();
    RgbaImage::from_raw(w, h, px).expect("same size")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_magic_numbers() {
        assert_eq!(special_of_bytes(&[0xFF, 0x0A, 1, 2]), Some(Special::Jxl));
        assert_eq!(
            special_of_bytes(&[
                0, 0, 0, 0x0C, b'J', b'X', b'L', b' ', 0x0D, 0x0A, 0x87, 0x0A
            ]),
            Some(Special::Jxl)
        );
        assert_eq!(special_of_bytes(b"8BPS\0\x01"), Some(Special::Psd));
        assert_eq!(
            special_of_bytes(b"\0\0\0\x18ftypheic\0\0\0\0"),
            Some(Special::Heif)
        );
        assert_eq!(special_of_bytes(b"\0\0\0\x18ftypavif\0\0\0\0"), None);
        assert_eq!(special_of_bytes(b"\x89PNG\r\n"), None);
    }

    #[test]
    fn linear_curve_matches_srgb() {
        let img = image::Rgba32FImage::from_raw(
            3,
            1,
            vec![
                0.0,
                0.0,
                0.0,
                1.0, //
                0.215_861,
                0.215_861,
                0.215_861,
                0.5, //
                4.0,
                1.0,
                f32::NAN,
                1.0,
            ],
        )
        .unwrap();
        let out = linear_to_srgb8(DynamicImage::ImageRgba32F(img)).into_raw();
        assert_eq!(
            out,
            vec![0, 0, 0, 255, 128, 128, 128, 128, 255, 255, 0, 255]
        );
    }

    #[test]
    fn reads_tiff_orientation() {
        // Little-endian TIFF, IFD0 at 8 with one entry: Orientation (274), SHORT, 1, value 6.
        let mut b = b"II*\0\x08\0\0\0".to_vec();
        b.extend_from_slice(&[1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0]);
        assert_eq!(tiff_orientation(&b), Some(6));
        let mut m = b"MM\0*\0\0\0\x08".to_vec();
        m.extend_from_slice(&[0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 8, 0, 0]);
        assert_eq!(tiff_orientation(&m), Some(8));
        assert_eq!(tiff_orientation(b"nope"), None);
    }
}
