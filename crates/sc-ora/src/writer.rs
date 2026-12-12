use std::fs::{self, File};
use std::io::{BufWriter, Cursor, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use image::{ImageFormat, RgbaImage};
use zip::CompressionMethod;
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

use crate::composite::{composite, thumbnail};
use crate::error::OraError;
use crate::model::Document;

const MIMETYPE: &[u8] = b"image/openraster";

/// Writes the document as an `.ora` file. The file is written to a temporary
/// sibling and renamed into place, so a failure never leaves a partial file.
pub fn write(doc: &Document, path: &Path) -> Result<(), OraError> {
    write_with_extras(doc, path, &[])
}

/// Like [`write`], plus extra entries stored after the OpenRaster ones (`name`, bytes). Readers that only know
/// OpenRaster ignore them, so an application can keep its own data in the file (names must not clash with the
/// OpenRaster entries).
pub fn write_with_extras(
    doc: &Document,
    path: &Path,
    extras: &[(String, Vec<u8>)],
) -> Result<(), OraError> {
    if doc.width == 0 || doc.height == 0 {
        return Err(OraError::Invalid("canvas has zero size".into()));
    }
    if let Some((name, _)) = extras.iter().find(|(n, _)| {
        n == "mimetype"
            || n == "stack.xml"
            || n == "mergedimage.png"
            || n.starts_with("data/")
            || n.starts_with("Thumbnails/")
    }) {
        return Err(OraError::Invalid(format!(
            "extra entry {name} clashes with OpenRaster"
        )));
    }
    let tmp = temp_path(path);
    let result = write_to(doc, &tmp, extras)
        .and_then(|()| sc_savefile::replace(&tmp, path).map_err(Into::into));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn temp_path(path: &Path) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos());
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    sc_savefile::temp_path(path, &format!(".{name}.{}-{nanos}.tmp", std::process::id()))
}

fn write_to(doc: &Document, tmp: &Path, extras: &[(String, Vec<u8>)]) -> Result<(), OraError> {
    let file = File::create(tmp)?;
    let mut zip = ZipWriter::new(BufWriter::new(file));
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    zip.start_file("mimetype", stored)?;
    zip.write_all(MIMETYPE)?;

    let n = doc.layers.len();
    let mut entries: Vec<(String, Vec<u8>)> = Vec::with_capacity(n + 2);
    // Layer N is the N-th entry of stack.xml (top-most first).
    for (i, layer) in doc.layers.iter().rev().enumerate() {
        entries.push((format!("data/layer{i}.png"), encode_png(&layer.image)?));
    }
    let merged = composite(doc);
    let thumb = thumbnail(&merged);
    entries.push(("mergedimage.png".into(), encode_png(&merged)?));
    entries.push(("Thumbnails/thumbnail.png".into(), encode_png(&thumb)?));

    zip.start_file("stack.xml", deflated)?;
    zip.write_all(stack_xml(doc).as_bytes())?;
    for (name, bytes) in entries.iter().chain(extras) {
        let opts = deflated.large_file(bytes.len() as u64 >= u32::MAX as u64);
        zip.start_file(name, opts)?;
        zip.write_all(bytes)?;
    }
    let mut out = zip.finish()?;
    out.flush()?;
    out.into_inner()
        .map_err(|e| OraError::Io(e.into_error()))?
        .sync_all()?;
    Ok(())
}

fn encode_png(img: &RgbaImage) -> Result<Vec<u8>, OraError> {
    if img.width() == 0 || img.height() == 0 {
        return Err(OraError::Invalid("layer image has zero size".into()));
    }
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Png)?;
    Ok(buf.into_inner())
}

fn stack_xml(doc: &Document) -> String {
    let mut xml = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    xml.push_str(&format!(
        "<image w=\"{}\" h=\"{}\" version=\"0.0.5\">\n <stack>\n",
        doc.width, doc.height
    ));
    for (i, layer) in doc.layers.iter().rev().enumerate() {
        let opacity = if layer.opacity.is_finite() {
            layer.opacity.clamp(0.0, 1.0)
        } else {
            1.0
        };
        let op = layer.foreign_op.as_deref().unwrap_or(layer.blend.op());
        xml.push_str(&format!(
            "  <layer src=\"data/layer{i}.png\" name=\"{}\" x=\"{}\" y=\"{}\" opacity=\"{opacity}\" visibility=\"{}\" composite-op=\"{}\"/>\n",
            escape(&layer.name),
            layer.x,
            layer.y,
            if layer.visible { "visible" } else { "hidden" },
            escape(op),
        ));
    }
    xml.push_str(" </stack>\n</image>\n");
    xml
}

/// Escapes an attribute value. Characters that XML 1.0 cannot represent are
/// dropped; whitespace controls become character references so they survive
/// attribute-value normalization.
fn escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\t' | '\n' | '\r' => out.push_str(&format!("&#{};", c as u32)),
            c if (c as u32) < 0x20 || c == '\u{FFFE}' || c == '\u{FFFF}' => {}
            c => out.push(c),
        }
    }
    out
}
