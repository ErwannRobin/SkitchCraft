use std::fs::File;
use std::io::{BufReader, Cursor, Read, Seek};
use std::path::Path;

use image::codecs::png::PngDecoder;
use image::{DynamicImage, ImageDecoder, RgbaImage};
use zip::ZipArchive;
use zip::result::ZipError;

use crate::composite::{composite, composite_layers};
use crate::error::OraError;
use crate::model::{Blend, Document, Layer, Limits, ReadResult};
use crate::stack::{self, Attrs, Node, StackSpec};

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
const MIMETYPE: &str = "image/openraster";
const MAX_STACK_XML: u64 = 64 * 1024 * 1024;

/// Reads an `.ora` file into a flat, bottom-first layer list.
pub fn read(path: &Path, limits: &Limits) -> Result<ReadResult, OraError> {
    let mut reader = Reader::open(path, limits)?;
    reader.check_mimetype();
    let document = reader.read_document()?;
    Ok(ReadResult {
        document,
        warnings: reader.warnings,
    })
}

/// Reads one extra entry (see `write_with_extras`) of at most `max_bytes`; `Ok(None)` when the file has no such
/// entry.
pub fn read_extra(path: &Path, name: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, OraError> {
    use std::io::Read;
    let mut zip = ZipArchive::new(BufReader::new(File::open(path)?))?;
    let Ok(entry) = zip.by_name(name) else {
        return Ok(None);
    };
    if entry.size() > max_bytes {
        return Err(OraError::Invalid(format!("{name} is too large")));
    }
    let mut out = Vec::with_capacity(entry.size() as usize);
    // the declared size may lie: never read more than the limit
    entry.take(max_bytes + 1).read_to_end(&mut out)?;
    if out.len() as u64 > max_bytes {
        return Err(OraError::Invalid(format!("{name} is too large")));
    }
    Ok(Some(out))
}

/// Reads the flattened image: `mergedimage.png` when present and valid,
/// otherwise the composite of the layers.
pub fn read_merged(path: &Path, limits: &Limits) -> Result<RgbaImage, OraError> {
    let mut reader = Reader::open(path, limits)?;
    // A damaged merged image (bad CRC, inflate error, bad PNG) falls back to the layers;
    // exceeding a limit does not.
    match reader.read_entry("mergedimage.png", u64::MAX) {
        Ok(Some(bytes)) => match reader.decode_png(&bytes, "mergedimage.png") {
            Ok(Some(img)) => return Ok(img),
            Ok(None) | Err(OraError::Png(_) | OraError::Io(_) | OraError::Zip(_)) => {}
            Err(e) => return Err(e),
        },
        Ok(None) | Err(OraError::Io(_) | OraError::Zip(_)) => {}
        Err(e) => return Err(e),
    }
    let mut reader = Reader::open(path, limits)?;
    Ok(composite(&reader.read_document()?))
}

/// Canvas size from the `<image w h>` of `stack.xml`, without reading any layer.
/// `None` when the file or its stack is unreadable.
pub fn canvas_size(path: &Path) -> Option<(u32, u32)> {
    let mut zip = ZipArchive::new(BufReader::new(File::open(path).ok()?)).ok()?;
    let mut xml = String::new();
    zip.by_name("stack.xml")
        .ok()?
        .take(MAX_STACK_XML)
        .read_to_string(&mut xml)
        .ok()?;
    let mut reader = quick_xml::Reader::from_str(&xml);
    loop {
        match reader.read_event().ok()? {
            quick_xml::events::Event::Start(e) | quick_xml::events::Event::Empty(e)
                if e.local_name().as_ref() == "image" =>
            {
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
            quick_xml::events::Event::Eof => return None,
            _ => {}
        }
    }
}

struct Reader<'a, R: Read + Seek> {
    archive: ZipArchive<R>,
    limits: &'a Limits,
    /// Bytes inflated from the archive so far.
    inflated: u64,
    /// RGBA bytes decoded so far.
    decoded: u64,
    warnings: Vec<String>,
}

impl<'a> Reader<'a, BufReader<File>> {
    fn open(path: &Path, limits: &'a Limits) -> Result<Self, OraError> {
        Self::new(BufReader::new(File::open(path)?), limits)
    }
}

impl<'a, R: Read + Seek> Reader<'a, R> {
    fn new(source: R, limits: &'a Limits) -> Result<Self, OraError> {
        Ok(Reader {
            archive: ZipArchive::new(source)?,
            limits,
            inflated: 0,
            decoded: 0,
            warnings: Vec::new(),
        })
    }

    fn check_mimetype(&mut self) {
        let content = match self.archive.by_name("mimetype") {
            Ok(f) => {
                let mut buf = Vec::new();
                f.take(64).read_to_end(&mut buf).ok().map(|_| buf)
            }
            Err(_) => None,
        };
        match content {
            None => self.warnings.push("missing `mimetype` entry".into()),
            Some(c) if c != MIMETYPE.as_bytes() => self
                .warnings
                .push("`mimetype` does not contain `image/openraster`".into()),
            Some(_) => {}
        }
    }

    /// Reads one named entry within the remaining inflate budget and `cap`.
    /// Returns `None` when the entry does not exist.
    fn read_entry(&mut self, name: &str, cap: u64) -> Result<Option<Vec<u8>>, OraError> {
        let remaining = self
            .limits
            .max_uncompressed_bytes
            .saturating_sub(self.inflated);
        let cap = cap.min(remaining);
        let file = match self.archive.by_name(name) {
            Ok(f) => f,
            Err(ZipError::FileNotFound) => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        let too_big = || OraError::LimitExceeded(format!("entry `{name}` is too large"));
        if file.size() > cap {
            return Err(too_big());
        }
        let mut buf = Vec::with_capacity(file.size() as usize);
        file.take(cap.saturating_add(1)).read_to_end(&mut buf)?;
        if buf.len() as u64 > cap {
            return Err(too_big());
        }
        self.inflated += buf.len() as u64;
        Ok(Some(buf))
    }

    /// Decodes a PNG after checking its header dimensions. Returns `None`
    /// (with a warning) when the data is not a PNG.
    fn decode_png(&mut self, bytes: &[u8], what: &str) -> Result<Option<RgbaImage>, OraError> {
        if !bytes.starts_with(PNG_SIGNATURE) {
            self.warnings
                .push(format!("`{what}` is not a PNG; ignored"));
            return Ok(None);
        }
        let mut decoder = PngDecoder::new(Cursor::new(bytes))?;
        let (w, h) = decoder.dimensions();
        let pixels = w as u64 * h as u64;
        if pixels > self.limits.max_canvas_pixels {
            return Err(OraError::LimitExceeded(format!(
                "`{what}` is {w}x{h}, over {} pixels",
                self.limits.max_canvas_pixels
            )));
        }
        self.charge_decoded(pixels * 4)?;
        let mut limits = image::Limits::no_limits();
        limits.max_image_width = Some(w);
        limits.max_image_height = Some(h);
        limits.max_alloc = Some(pixels * 8 + (16 << 20));
        decoder.set_limits(limits)?;
        Ok(Some(DynamicImage::from_decoder(decoder)?.into_rgba8()))
    }

    fn charge_decoded(&mut self, bytes: u64) -> Result<(), OraError> {
        self.decoded = self.decoded.saturating_add(bytes);
        if self.decoded > self.limits.max_uncompressed_bytes {
            return Err(OraError::LimitExceeded(
                "decoded pixel data exceeds the memory limit".into(),
            ));
        }
        Ok(())
    }

    fn read_document(&mut self) -> Result<Document, OraError> {
        let xml = self
            .read_entry("stack.xml", MAX_STACK_XML)?
            .ok_or_else(|| OraError::Invalid("missing stack.xml".into()))?;
        let mut warnings = Vec::new();
        let parsed = stack::parse(&xml, self.limits, &mut warnings)?;
        self.warnings.append(&mut warnings);
        let layers = self.flatten(&parsed.root, true)?;
        Ok(Document {
            width: parsed.width,
            height: parsed.height,
            layers,
        })
    }

    /// Flattens a stack into bottom-first layers in the parent's coordinates.
    fn flatten(&mut self, spec: &StackSpec, is_root: bool) -> Result<Vec<Layer>, OraError> {
        let mut layers = Vec::new();
        for node in spec.children.iter().rev() {
            match node {
                Node::Layer(attrs) => layers.extend(self.load_layer(attrs)?),
                Node::Stack(child) => layers.extend(self.flatten(child, false)?),
            }
        }
        let name = spec.attrs.get("name").cloned().unwrap_or_default();
        let opacity = self.opacity(&spec.attrs, &name);
        let visible = spec.attrs.get("visibility").is_none_or(|v| v != "hidden");
        let (blend, pass_through) = match spec.attrs.get("composite-op").map(String::as_str) {
            None => (Blend::Normal, false),
            Some("pass-through") => (Blend::Normal, true),
            Some(op) => match Blend::from_op(op) {
                Some(b) => (b, false),
                None => {
                    self.warnings.push(format!(
                        "group '{name}': composite-op '{op}' is not supported; shown as Normal"
                    ));
                    (Blend::Normal, false)
                }
            },
        };
        let non_isolated = pass_through || spec.attrs.get("isolation").is_some_and(|v| v == "auto");
        let (dx, dy) = (
            self.int(&spec.attrs, "x", &name),
            self.int(&spec.attrs, "y", &name),
        );

        if !visible {
            layers.iter_mut().for_each(|l| l.visible = false);
        } else {
            let shown: Vec<usize> = (0..layers.len())
                .filter(|&i| layers[i].visible && layers[i].opacity > 0.0)
                .collect();
            let neutral = opacity >= 1.0 && blend == Blend::Normal;
            if is_root && neutral {
                // The root stack is the canvas: nothing to fold.
            } else if shown.is_empty() {
                // Nothing visible to fold.
            } else if shown.len() == 1 {
                // A lone child over a transparent backdrop takes the group's
                // blend mode and opacity.
                let l = &mut layers[shown[0]];
                l.opacity *= opacity;
                l.blend = blend;
                l.foreign_op = None;
            } else if neutral
                && (non_isolated || shown.iter().all(|&i| layers[i].blend == Blend::Normal))
            {
                // Plain source-over is associative: flattening is equivalent.
            } else {
                let rasterized = self.rasterize(&name, &layers, opacity, blend)?;
                layers = vec![rasterized];
            }
        }
        if dx != 0 || dy != 0 {
            for l in &mut layers {
                l.x = l.x.saturating_add(dx);
                l.y = l.y.saturating_add(dy);
            }
        }
        Ok(layers)
    }

    fn rasterize(
        &mut self,
        name: &str,
        layers: &[Layer],
        opacity: f32,
        blend: Blend,
    ) -> Result<Layer, OraError> {
        let (mut x0, mut y0, mut x1, mut y1) = (i64::MAX, i64::MAX, i64::MIN, i64::MIN);
        for l in layers.iter().filter(|l| l.visible && l.opacity > 0.0) {
            x0 = x0.min(l.x as i64);
            y0 = y0.min(l.y as i64);
            x1 = x1.max(l.x as i64 + l.image.width() as i64);
            y1 = y1.max(l.y as i64 + l.image.height() as i64);
        }
        let (w, h) = ((x1 - x0) as u64, (y1 - y0) as u64);
        if w * h > self.limits.max_canvas_pixels {
            return Err(OraError::LimitExceeded(format!(
                "group '{name}' is too large to rasterize"
            )));
        }
        self.charge_decoded(w * h * 4)?;
        self.warnings.push(format!(
            "group '{name}' cannot be represented as plain layers; rasterized to one layer"
        ));
        Ok(Layer {
            name: name.to_owned(),
            x: x0 as i32,
            y: y0 as i32,
            opacity,
            visible: true,
            blend,
            foreign_op: None,
            image: composite_layers(w as u32, h as u32, layers, x0, y0),
        })
    }

    fn load_layer(&mut self, attrs: &Attrs) -> Result<Option<Layer>, OraError> {
        let name = attrs
            .get("name")
            .cloned()
            .unwrap_or_else(|| "Layer".to_owned());
        let Some(src) = attrs.get("src") else {
            self.warnings
                .push(format!("layer '{name}' has no `src`; ignored"));
            return Ok(None);
        };
        let path = safe_path(src)?;
        if !path.to_ascii_lowercase().ends_with(".png") {
            self.warnings.push(format!(
                "layer '{name}' source `{src}` is not a PNG; ignored"
            ));
            return Ok(None);
        }
        let Some(bytes) = self.read_entry(&path, u64::MAX)? else {
            self.warnings
                .push(format!("layer '{name}' source `{src}` is missing; ignored"));
            return Ok(None);
        };
        let Some(image) = self.decode_png(&bytes, src)? else {
            return Ok(None);
        };
        let (blend, foreign_op) = match attrs.get("composite-op").map(String::as_str) {
            None => (Blend::Normal, None),
            Some(op) => match Blend::from_op(op) {
                Some(b) => (b, None),
                None => {
                    self.warnings.push(format!(
                        "layer '{name}': composite-op '{op}' is not supported; shown as Normal"
                    ));
                    (Blend::Normal, Some(op.to_owned()))
                }
            },
        };
        Ok(Some(Layer {
            x: self.int(attrs, "x", &name),
            y: self.int(attrs, "y", &name),
            opacity: self.opacity(attrs, &name),
            visible: attrs.get("visibility").is_none_or(|v| v != "hidden"),
            blend,
            foreign_op,
            name,
            image,
        }))
    }

    fn opacity(&mut self, attrs: &Attrs, name: &str) -> f32 {
        match attrs.get("opacity") {
            None => 1.0,
            Some(v) => match v.trim().parse::<f32>() {
                Ok(o) if o.is_finite() => o.clamp(0.0, 1.0),
                _ => {
                    self.warnings
                        .push(format!("'{name}': invalid opacity `{v}`; using 1"));
                    1.0
                }
            },
        }
    }

    fn int(&mut self, attrs: &Attrs, key: &str, name: &str) -> i32 {
        match attrs.get(key) {
            None => 0,
            Some(v) => {
                let v = v.trim();
                if let Ok(n) = v.parse::<i32>() {
                    n
                } else if let Ok(f) = v.parse::<f64>()
                    && f.is_finite()
                {
                    f.round().clamp(i32::MIN as f64, i32::MAX as f64) as i32
                } else {
                    self.warnings
                        .push(format!("'{name}': invalid {key} `{v}`; using 0"));
                    0
                }
            }
        }
    }
}

/// Validates a `src` path from `stack.xml` and returns it normalized to
/// `/`-separated components. Absolute paths, drive letters and `..` are
/// rejected.
fn safe_path(src: &str) -> Result<String, OraError> {
    let bad = || OraError::UnsafePath(src.to_owned());
    if src.is_empty() || src.contains('\0') || src.starts_with(['/', '\\']) {
        return Err(bad());
    }
    let bytes = src.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(bad());
    }
    let mut parts = Vec::new();
    for part in src.split(['/', '\\']) {
        match part {
            ".." => return Err(bad()),
            "" | "." => {}
            p => parts.push(p),
        }
    }
    if parts.is_empty() {
        return Err(bad());
    }
    Ok(parts.join("/"))
}
