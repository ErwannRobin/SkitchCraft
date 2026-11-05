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

fn svg_size(path: &Path) -> Option<(u32, u32)> {
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(MAX_TEXT_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MAX_TEXT_BYTES {
        return None;
    }
    if bytes.starts_with(&[0x1f, 0x8b]) {
        let mut out = Vec::new();
        flate2::read::GzDecoder::new(bytes.as_slice())
            .take(MAX_TEXT_BYTES + 1)
            .read_to_end(&mut out)
            .ok()?;
        if out.len() as u64 > MAX_TEXT_BYTES {
            return None;
        }
        bytes = out;
    }
    let tree = usvg::Tree::from_data(&bytes, &usvg::Options::default()).ok()?;
    let size = tree.size();
    let round = |v: f32| (v.is_finite() && v >= 0.5).then(|| v.round() as u32);
    Some((round(size.width())?, round(size.height())?))
}
