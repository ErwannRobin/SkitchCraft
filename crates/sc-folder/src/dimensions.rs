//! Header-only pixel size reads for the dimensions sort.

use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use image::{ImageDecoder, ImageReader};
use quick_xml::Reader;
use quick_xml::events::Event;
use rayon::prelude::*;

use crate::FolderEntry;

/// Largest `stack.xml` or SVG text read for a size (decompressed).
const MAX_TEXT_BYTES: u64 = 64 << 20;

/// Fills `width` and `height` of every entry, reading headers in parallel.
pub(crate) fn fill(entries: &mut [FolderEntry]) {
    entries.par_iter_mut().for_each(|e| {
        if let Some((w, h)) = read_dimensions(Path::new(&e.path)) {
            e.width = Some(w);
            e.height = Some(h);
        }
    });
}

/// Pixel size of an image file from its header: EXIF orientation applied for raster formats,
/// `<image w h>` for ORA, the intrinsic size for SVG. `None` when unreadable or zero.
pub fn read_dimensions(path: &Path) -> Option<(u32, u32)> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let (w, h) = match ext.as_str() {
        "ora" => ora_size(path)?,
        "svg" | "svgz" => svg_size(path)?,
        "psd" => psd_size(path)?,
        "xcf" => xcf_size(path)?,
        "jxl" => jxl_size(path)?,
        "heic" | "heif" | "hif" | "dng" | "cr2" | "cr3" | "crw" | "nef" | "nrw" | "arw" | "srf"
        | "sr2" | "raf" | "orf" | "rw2" | "rwl" | "pef" | "srw" | "x3f" | "erf" | "3fr" | "fff"
        | "iiq" | "mos" | "mef" | "mrw" | "kdc" | "dcr" => sc_oscodec::dimensions(path)?,
        _ => raster_size(path)?,
    };
    (w > 0 && h > 0).then_some((w, h))
}

fn raster_size(path: &Path) -> Option<(u32, u32)> {
    let mut decoder = ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .into_decoder()
        .ok()?;
    let (w, h) = decoder.dimensions();
    // EXIF orientations 5..=8 swap the axes.
    let swapped = decoder.orientation().is_ok_and(|o| o.to_exif() >= 5);
    Some(if swapped { (h, w) } else { (w, h) })
}

/// Width and height from a Photoshop header (big-endian height at 14, width at 18).
fn psd_size(path: &Path) -> Option<(u32, u32)> {
    let mut head = [0u8; 22];
    File::open(path).ok()?.read_exact(&mut head).ok()?;
    if &head[..4] != b"8BPS" {
        return None;
    }
    let be = |i: usize| u32::from_be_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]);
    Some((be(18), be(14)))
}

/// Width and height from a GIMP header ("gimp xcf " and a 4-byte version, a NUL, then big-endian width and height).
fn xcf_size(path: &Path) -> Option<(u32, u32)> {
    let mut head = [0u8; 22];
    File::open(path).ok()?.read_exact(&mut head).ok()?;
    if &head[..9] != b"gimp xcf " || head[13] != 0 {
        return None;
    }
    let be = |i: usize| u32::from_be_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]);
    Some((be(14), be(18)))
}

/// Most bytes of a JPEG XL file read for its header (it sits at the start, or after a few small boxes).
const JXL_HEADER_BYTES: u64 = 1 << 20;

/// Width and height of a JPEG XL file, orientation applied, from its header only.
fn jxl_size(path: &Path) -> Option<(u32, u32)> {
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(JXL_HEADER_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    let mut uninit = jxl_oxide::JxlImage::builder().build_uninit();
    uninit.feed_bytes(&bytes).ok()?;
    match uninit.try_init().ok()? {
        jxl_oxide::InitializeResult::Initialized(img) => Some((img.width(), img.height())),
        jxl_oxide::InitializeResult::NeedMoreData(_) => None,
    }
}

fn ora_size(path: &Path) -> Option<(u32, u32)> {
    let mut zip = zip::ZipArchive::new(BufReader::new(File::open(path).ok()?)).ok()?;
    let mut xml = String::new();
    zip.by_name("stack.xml")
        .ok()?
        .take(MAX_TEXT_BYTES)
        .read_to_string(&mut xml)
        .ok()?;
    let mut reader = Reader::from_str(&xml);
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) if e.local_name().as_ref() == "image" => {
                let attr = |name: &str| -> Option<u32> {
                    let a = e.try_get_attribute(name).ok()??;
                    a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
                        .ok()?
                        .trim()
                        .parse()
                        .ok()
                };
                return Some((attr("w")?, attr("h")?));
            }
            Event::Eof => return None,
            _ => {}
        }
    }
}

/// Most bytes of (decompressed) SVG text examined; the root element is always near the start.
const SVG_PREFIX_BYTES: u64 = 1 << 20;
/// Most compressed bytes read from an `.svgz`.
const SVGZ_INPUT_BYTES: u64 = 4 << 20;

/// Intrinsic size from the root `<svg>` attributes only. No renderer, no external references,
/// and only a bounded prefix is read or inflated (once).
fn svg_size(path: &Path) -> Option<(u32, u32)> {
    let gz = path.extension()?.to_str()?.eq_ignore_ascii_case("svgz");
    let mut head = Vec::new();
    let file = File::open(path).ok()?;
    if gz {
        flate2::read::GzDecoder::new(file.take(SVGZ_INPUT_BYTES))
            .take(SVG_PREFIX_BYTES)
            .read_to_end(&mut head)
            // A truncated stream still holds the root element.
            .ok()
            .or((!head.is_empty()).then_some(0))?;
    } else {
        file.take(SVG_PREFIX_BYTES).read_to_end(&mut head).ok()?;
    }
    svg_root_size(&String::from_utf8_lossy(&head))
}

fn svg_root_size(text: &str) -> Option<(u32, u32)> {
    let mut reader = Reader::from_str(text);
    let root = loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) => break e,
            Event::Eof => return None,
            _ => {}
        }
    };
    if root.local_name().as_ref() != "svg" {
        return None;
    }
    let attr = |name: &str| -> Option<String> {
        let a = root.try_get_attribute(name).ok()??;
        Some(
            a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .ok()?
                .into_owned(),
        )
    };
    let width = attr("width");
    let height = attr("height");
    let view_box = attr("viewBox").and_then(|v| {
        let n: Vec<f64> = v
            .split(|c: char| c == ',' || c.is_whitespace())
            .filter(|t| !t.is_empty())
            .map(|t| t.parse().ok())
            .collect::<Option<_>>()?;
        (n.len() == 4 && n[2] > 0.0 && n[3] > 0.0).then_some((n[2], n[3]))
    });
    // A missing side follows the viewBox; relative units give no size.
    let (w, h) = match (width.as_deref().map(css_px), height.as_deref().map(css_px)) {
        (Some(w), Some(h)) => (w?, h?),
        (Some(w), None) => {
            let (sc, vh) = view_box?;
            let w = w?;
            (w, w * vh / sc)
        }
        (None, Some(h)) => {
            let (sc, vh) = view_box?;
            let h = h?;
            (h * sc / vh, h)
        }
        (None, None) => view_box?,
    };
    let round = |v: f64| {
        (v.is_finite() && (0.5..=f64::from(u32::MAX)).contains(&v)).then(|| v.round() as u32)
    };
    Some((round(w)?, round(h)?))
}

/// A CSS length in absolute units as pixels (96 dpi); `None` for relative or unknown units.
fn css_px(v: &str) -> Option<f64> {
    let v = v.trim();
    let b = v.as_bytes();
    let mut end = 0;
    while end < b.len() && (b[end].is_ascii_digit() || matches!(b[end], b'.' | b'+' | b'-')) {
        end += 1;
    }
    // An exponent needs a digit (or sign and digit) after the "e"; otherwise "em"/"ex" is a unit.
    if matches!(b.get(end), Some(b'e' | b'E')) {
        let mut j = end + 1;
        if matches!(b.get(j), Some(b'+' | b'-')) {
            j += 1;
        }
        if b.get(j).is_some_and(u8::is_ascii_digit) {
            while b.get(j).is_some_and(u8::is_ascii_digit) {
                j += 1;
            }
            end = j;
        }
    }
    let value: f64 = v[..end].parse().ok()?;
    let k = match v[end..].trim().to_ascii_lowercase().as_str() {
        "" | "px" => 1.0,
        "pt" => 96.0 / 72.0,
        "pc" => 16.0,
        "in" => 96.0,
        "cm" => 96.0 / 2.54,
        "mm" => 96.0 / 25.4,
        _ => return None,
    };
    Some(value * k)
}
