//! Annotated PDFs.
//!
//! The app shows each page of a PDF as a picture (rendered in the display orientation, the page's crop box filling
//! it) and annotates those pictures. Saving goes back to the original PDF page by page:
//! - an untouched page is copied as it is (text, links and vectors kept);
//! - an annotated page keeps its own content and gets the drawing on top, as a transparent image covering the page
//!   (and a new crop box when the picture was cropped);
//! - lines of the page's own text that were edited are removed from its content and written again as real text (see
//!   `text.rs`), still with the page's own content otherwise;
//! - a page that must not keep what is under the drawing (obscured areas) or whose picture was edited (turned,
//!   resized...) is replaced by the flattened picture: its text, images and links are gone from the file.

use std::io::Write;
use std::path::Path;

use image::RgbaImage;

mod links;
mod text;
pub use links::{LinkOut, LinkTarget};
use lopdf::{Document, Object, ObjectId, Stream, dictionary};
pub use text::{EditReport, LineEdit};

#[derive(Debug, thiserror::Error)]
pub enum PdfError {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("pdf: {0}")]
    Pdf(#[from] lopdf::Error),
    #[error("{0}")]
    Invalid(String),
}

/// What to do with one page (0-based `index`).
pub enum PageChange {
    /// Draw `overlay` (straight alpha, the size the page was rendered at) over the page; `crop` (picture pixels:
    /// x, y, width, height from the top left) becomes the page's crop box.
    Overlay {
        overlay: RgbaImage,
        crop: Option<[f64; 4]>,
        /// Edited lines of the page's own text (picture pixels of `overlay`'s size).
        text: Vec<LineEdit>,
    },
    /// Replace the page by a JPEG picture of `width` x `height` pixels. `render_width` is the width the page was
    /// rendered at (display orientation): it keeps the page's physical scale.
    Replace {
        jpeg: Vec<u8>,
        width: u32,
        height: u32,
        render_width: u32,
    },
}

pub struct PageEdit {
    pub index: usize,
    pub change: PageChange,
    /// The links the page must have once saved (boxes in the picture the page change was made on). `None`: the
    /// page's links stay as the change leaves them (kept on an overlay page, gone from a replaced one); `Some`: the
    /// page has exactly these links, whatever it had before.
    pub links: Option<Vec<LinkOut>>,
}

/// Number of pages.
pub fn page_count(src: &Path) -> Result<usize, PdfError> {
    Ok(Document::load(src)?.get_pages().len())
}

fn num(o: &Object) -> Option<f64> {
    match o {
        Object::Integer(i) => Some(*i as f64),
        Object::Real(r) => Some(*r),
        _ => None,
    }
}

/// A page attribute, looked up through the parents (MediaBox, CropBox, Rotate and Resources are inheritable).
fn inherited(doc: &Document, page: ObjectId, key: &[u8]) -> Option<Object> {
    let mut id = page;
    for _ in 0..32 {
        let dict = doc.get_dictionary(id).ok()?;
        if let Ok(v) = dict.get(key) {
            return Some(match v {
                Object::Reference(r) => doc.get_object(*r).ok()?.clone(),
                other => other.clone(),
            });
        }
        id = dict.get(b"Parent").ok()?.as_reference().ok()?;
    }
    None
}

fn rect(o: Option<Object>) -> Option<[f64; 4]> {
    let Object::Array(a) = o? else { return None };
    if a.len() != 4 {
        return None;
    }
    let v: Vec<f64> = a.iter().filter_map(num).collect();
    if v.len() != 4 {
        return None;
    }
    Some([
        v[0].min(v[2]),
        v[1].min(v[3]),
        v[0].max(v[2]),
        v[1].max(v[3]),
    ])
}

/// The visible box (crop box within the media box) and the rotation in quarter turns clockwise.
fn page_view(doc: &Document, page: ObjectId) -> ([f64; 4], i64) {
    let media = rect(inherited(doc, page, b"MediaBox")).unwrap_or([0.0, 0.0, 612.0, 792.0]);
    let crop = rect(inherited(doc, page, b"CropBox")).unwrap_or(media);
    let b = [
        crop[0].max(media[0]),
        crop[1].max(media[1]),
        crop[2].min(media[2]),
        crop[3].min(media[3]),
    ];
    let b = if b[2] > b[0] && b[3] > b[1] { b } else { media };
    let rot = inherited(doc, page, b"Rotate")
        .and_then(|o| num(&o))
        .unwrap_or(0.0) as i64;
    (b, (rot / 90).rem_euclid(4))
}

/// `cm` matrix mapping a picture's unit square (as shown: x right, y up) onto the page's visible box.
fn picture_matrix(b: [f64; 4], quarter: i64) -> [f64; 6] {
    let (w, h) = (b[2] - b[0], b[3] - b[1]);
    match quarter {
        // turned a quarter clockwise: the picture's bottom left is the box's bottom right
        1 => [0.0, h, -w, 0.0, b[2], b[1]],
        2 => [-w, 0.0, 0.0, -h, b[2], b[3]],
        3 => [0.0, -h, w, 0.0, b[0], b[3]],
        _ => [w, 0.0, 0.0, h, b[0], b[1]],
    }
}

fn apply(m: &[f64; 6], u: f64, v: f64) -> (f64, f64) {
    (m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5])
}

fn real(v: f64) -> Object {
    Object::Real(v)
}

fn zlib(data: &[u8]) -> Result<Vec<u8>, PdfError> {
    let mut e = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    e.write_all(data)?;
    Ok(e.finish()?)
}

/// Adds the RGBA picture as an image XObject with a soft mask; returns its id.
fn add_rgba(doc: &mut Document, img: &RgbaImage) -> Result<ObjectId, PdfError> {
    let (w, h) = img.dimensions();
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    let mut alpha = Vec::with_capacity((w * h) as usize);
    for p in img.pixels() {
        rgb.extend_from_slice(&p.0[..3]);
        alpha.push(p.0[3]);
    }
    let mask = doc.add_object(Stream::new(
        dictionary! {
            "Type" => "XObject", "Subtype" => "Image", "Width" => i64::from(w), "Height" => i64::from(h),
            "ColorSpace" => "DeviceGray", "BitsPerComponent" => 8, "Filter" => "FlateDecode",
        },
        zlib(&alpha)?,
    ));
    Ok(doc.add_object(Stream::new(
        dictionary! {
            "Type" => "XObject", "Subtype" => "Image", "Width" => i64::from(w), "Height" => i64::from(h),
            "ColorSpace" => "DeviceRGB", "BitsPerComponent" => 8, "Filter" => "FlateDecode", "SMask" => mask,
        },
        zlib(&rgb)?,
    )))
}

fn page_content(doc: &Document, page: ObjectId) -> Vec<u8> {
    doc.get_page_content(page)
}

/// Writes `src` with `edits` applied to `out` (through a temporary file, so a failure leaves nothing half written).
/// The report says what could not be done exactly for edited text lines (never an error).
pub fn write_edited(src: &Path, edits: &[PageEdit], out: &Path) -> Result<EditReport, PdfError> {
    let mut report = EditReport::default();
    let mut doc = Document::load(src)?;
    if doc.is_encrypted() {
        return Err(PdfError::Invalid(
            "this PDF is protected by a password; it cannot be changed".into(),
        ));
    }
    let pages: Vec<ObjectId> = doc.get_pages().values().copied().collect();
    for e in edits {
        let Some(&page) = pages.get(e.index) else {
            return Err(PdfError::Invalid(format!(
                "page {} does not exist",
                e.index + 1
            )));
        };
        let (b, quarter) = page_view(&doc, page);
        match &e.change {
            PageChange::Overlay {
                overlay,
                crop,
                text,
            } => {
                let m = picture_matrix(b, quarter);
                // the page's own resources, made local so the picture can join them without touching other pages
                let mut res = match inherited(&doc, page, b"Resources") {
                    Some(Object::Dictionary(d)) => d,
                    _ => lopdf::Dictionary::new(),
                };
                let mut body = page_content(&doc, page);
                let mut extra = Vec::new();
                if !text.is_empty() {
                    let frame = text::Frame {
                        m,
                        pw: f64::from(overlay.width()),
                        ph: f64::from(overlay.height()),
                    };
                    let done = text::apply(&mut doc, page, &body, &frame, text, &mut report);
                    body = done.body;
                    extra = done.extra;
                    if !done.fonts.is_empty() {
                        let mut fonts = match res.get(b"Font") {
                            Ok(Object::Dictionary(d)) => d.clone(),
                            Ok(Object::Reference(r)) => {
                                doc.get_dictionary(*r).cloned().unwrap_or_default()
                            }
                            _ => lopdf::Dictionary::new(),
                        };
                        for (name, id) in done.fonts {
                            fonts.set(name.into_bytes(), id);
                        }
                        res.set("Font", Object::Dictionary(fonts));
                    }
                }
                // a picture with nothing drawn on it (only edited text) is not worth a page-sized image
                let blank = overlay.pixels().all(|p| p.0[3] == 0);
                let mut draw = String::new();
                if !blank {
                    let im = add_rgba(&mut doc, overlay)?;
                    let mut xo = match res.get(b"XObject") {
                        Ok(Object::Dictionary(d)) => d.clone(),
                        Ok(Object::Reference(r)) => {
                            doc.get_dictionary(*r).cloned().unwrap_or_default()
                        }
                        _ => lopdf::Dictionary::new(),
                    };
                    let mut name = String::from("SkcAnnot");
                    while xo.has(name.as_bytes()) {
                        name.push('x');
                    }
                    xo.set(name.as_bytes().to_vec(), im);
                    res.set("XObject", Object::Dictionary(xo));
                    draw = format!(
                        "q {} {} {} {} {} {} cm /{} Do Q\n",
                        m[0], m[1], m[2], m[3], m[4], m[5], name
                    );
                }
                let mut content = b"q\n".to_vec();
                content.extend(body);
                content.extend(b"\nQ\n");
                content.extend(extra);
                content.extend(draw.into_bytes());
                let cid = doc.add_object(
                    Stream::new(lopdf::Dictionary::new(), zlib(&content)?).with_compression(false),
                );
                if let Ok(Object::Stream(s)) = doc.get_object_mut(cid) {
                    s.dict.set("Filter", "FlateDecode");
                }
                let dict = doc.get_dictionary_mut(page)?;
                dict.set("Contents", cid);
                dict.set("Resources", Object::Dictionary(res));
                if let Some([x, y, w, h]) = crop {
                    let (pw, ph) = (f64::from(overlay.width()), f64::from(overlay.height()));
                    let (u0, u1) = (x / pw, (x + w) / pw);
                    let (v0, v1) = (1.0 - (y + h) / ph, 1.0 - y / ph);
                    let pts = [
                        apply(&m, u0, v0),
                        apply(&m, u1, v0),
                        apply(&m, u0, v1),
                        apply(&m, u1, v1),
                    ];
                    let xs = pts.iter().map(|p| p.0);
                    let ys = pts.iter().map(|p| p.1);
                    let (x0, x1) = (
                        xs.clone().fold(f64::MAX, f64::min),
                        xs.fold(f64::MIN, f64::max),
                    );
                    let (y0, y1) = (
                        ys.clone().fold(f64::MAX, f64::min),
                        ys.fold(f64::MIN, f64::max),
                    );
                    dict.set("CropBox", vec![real(x0), real(y0), real(x1), real(y1)]);
                }
                if let Some(list) = &e.links {
                    let frame = text::Frame {
                        m,
                        pw: f64::from(overlay.width()),
                        ph: f64::from(overlay.height()),
                    };
                    let mapped: Vec<_> = list
                        .iter()
                        .map(|l| {
                            let [x, y, w, h] = l.rect;
                            let pts = [
                                frame.to_page(x, y),
                                frame.to_page(x + w, y),
                                frame.to_page(x, y + h),
                                frame.to_page(x + w, y + h),
                            ];
                            let lo = |f: fn(&(f64, f64)) -> f64| {
                                pts.iter().map(f).fold(f64::INFINITY, f64::min)
                            };
                            let hi = |f: fn(&(f64, f64)) -> f64| {
                                pts.iter().map(f).fold(f64::NEG_INFINITY, f64::max)
                            };
                            links::PageLink {
                                rect: [lo(|p| p.0), lo(|p| p.1), hi(|p| p.0), hi(|p| p.1)],
                                target: &l.target,
                            }
                        })
                        .collect();
                    links::rewrite(&mut doc, page, &pages, &mapped, true);
                }
            }
            PageChange::Replace {
                jpeg,
                width,
                height,
                render_width,
            } => {
                // keep the page's physical scale: the rendered width spans the visible width (as shown)
                let shown_w = if quarter % 2 == 1 {
                    b[3] - b[1]
                } else {
                    b[2] - b[0]
                };
                let k = shown_w / f64::from((*render_width).max(1));
                let (pw, ph) = (f64::from(*width) * k, f64::from(*height) * k);
                let im = doc.add_object(Stream::new(
                    dictionary! {
                        "Type" => "XObject", "Subtype" => "Image", "Width" => i64::from(*width), "Height" => i64::from(*height),
                        "ColorSpace" => "DeviceRGB", "BitsPerComponent" => 8, "Filter" => "DCTDecode",
                    },
                    jpeg.clone(),
                ).with_compression(false));
                let content = format!("q {pw} 0 0 {ph} 0 0 cm /SkcPage Do Q\n").into_bytes();
                let cid = doc.add_object(Stream::new(lopdf::Dictionary::new(), content));
                let dict = doc.get_dictionary_mut(page)?;
                dict.set("Contents", cid);
                dict.set(
                    "Resources",
                    dictionary! { "XObject" => dictionary! { "SkcPage" => im } },
                );
                dict.set("MediaBox", vec![real(0.0), real(0.0), real(pw), real(ph)]);
                dict.set("Rotate", 0);
                // nothing of the old page stays behind: links, form fields, notes, thumbnails
                for k in [
                    &b"CropBox"[..],
                    b"BleedBox",
                    b"TrimBox",
                    b"ArtBox",
                    b"Annots",
                    b"Thumb",
                    b"StructParents",
                    b"Group",
                ] {
                    dict.remove(k);
                }
                if let Some(list) = &e.links {
                    // the picture is the page now: its pixels keep the page's scale, y runs up from the bottom
                    let (wf, hf) = (f64::from(*width), f64::from(*height));
                    let mapped: Vec<_> = list
                        .iter()
                        .filter_map(|l| {
                            let [x, y, w, h] = l.rect;
                            let (x0, x1) = (x.max(0.0), (x + w).min(wf));
                            let (y0, y1) = (y.max(0.0), (y + h).min(hf));
                            // a link outside the picture is dropped, one partly outside is clipped
                            (x1 > x0 && y1 > y0).then_some(links::PageLink {
                                rect: [x0 * k, (hf - y1) * k, x1 * k, (hf - y0) * k],
                                target: &l.target,
                            })
                        })
                        .collect();
                    links::rewrite(&mut doc, page, &pages, &mapped, false);
                }
            }
        }
    }
    doc.prune_objects();
    let name = out.file_name().unwrap_or_default().to_string_lossy();
    let tmp = sc_savefile::temp_path(out, &format!("{name}.skc-tmp"));
    let res = doc
        .save(&tmp)
        .map(|_| ())
        .map_err(PdfError::from)
        .and_then(|()| sc_savefile::replace(&tmp, out).map_err(Into::into));
    if res.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    res.map(|()| report)
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod text_tests;
