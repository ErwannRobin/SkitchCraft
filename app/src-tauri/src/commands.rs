//! Tauri commands (contract: docs/phase0/prototype-architecture.md).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sc_annotate::{Annotation, Rect};
use sc_engine::{ExportFormat, ImageSummary, Raster};
use sc_folder::{FolderEntry, SortKey};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

use crate::error::CmdError;
use crate::pdf_text::{PdfLineEdit, PdfSaveNotes};
use crate::state::{AppState, EngineStats};

pub(crate) type Shared<'a> = State<'a, Arc<AppState>>;

pub(crate) async fn blocking<T, F>(f: F) -> Result<T, CmdError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, CmdError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| CmdError::new("io", format!("background task failed: {e}")))?
}

#[tauri::command]
pub async fn open_image(state: Shared<'_>, path: String) -> Result<ImageSummary, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let (img, from_cache) = state.store.open(Path::new(&path))?;
        Ok(img.summary(from_cache))
    })
    .await
}

#[tauri::command]
pub async fn close_image(state: Shared<'_>, doc_id: u64) -> Result<(), CmdError> {
    state.store.close(doc_id);
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderListing {
    pub listing_id: u64,
    pub folder: String,
    pub entries: Vec<FolderEntry>,
    pub selected_index: Option<usize>,
}

fn list_folder_impl(
    state: &AppState,
    path: &str,
    sort: SortKey,
) -> Result<FolderListing, CmdError> {
    let p = dunce::canonicalize(path)?;
    let (folder, entries, selected_index): (PathBuf, _, _) = if p.is_dir() {
        let entries = sc_folder::scan(&p, sort).map_err(listing_err)?;
        (p, entries, None)
    } else {
        let (entries, idx) = sc_folder::siblings(&p, sort).map_err(listing_err)?;
        let folder = p.parent().map(Path::to_path_buf).unwrap_or_default();
        (folder, entries, idx)
    };
    Ok(FolderListing {
        listing_id: state.add_listing(entries.clone()),
        folder: folder.to_string_lossy().into_owned(),
        entries,
        selected_index,
    })
}

/// A folder the app may not read (Mac App Store sandbox: only the file picked is open) fails with the code
/// "permission_denied", so the UI can ask for access to it.
fn listing_err(e: std::io::Error) -> CmdError {
    if e.kind() == std::io::ErrorKind::PermissionDenied {
        CmdError::new("permission_denied", e.to_string())
    } else {
        e.into()
    }
}

#[tauri::command]
pub async fn list_folder(
    state: Shared<'_>,
    path: String,
    sort: Option<SortKey>,
) -> Result<FolderListing, CmdError> {
    let state = state.inner().clone();
    blocking(move || list_folder_impl(&state, &path, sort.unwrap_or(SortKey::Name))).await
}

#[tauri::command]
pub async fn preload_images(state: Shared<'_>, paths: Vec<String>) -> Result<(), CmdError> {
    for path in paths {
        let state = state.inner().clone();
        // Fire and forget; the gate keeps at most 2 preloads decoding at once.
        tauri::async_runtime::spawn_blocking(move || {
            let _permit = state.preload_gate.acquire();
            let _ = state.store.preload(Path::new(&path));
        });
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub out_path: String,
    pub width: u32,
    pub height: u32,
    pub render_ms: f64,
    pub encode_ms: f64,
    pub bytes: u64,
    pub redactions_verified: bool,
    pub warnings: Vec<String>,
}

/// Snaps `crop` outward to whole pixels and clips it to a `width` x `height` image.
/// Returns `(x, y, w, h)`, or `None` when the result is empty or not finite.
fn snap_crop(crop: &Rect, width: u32, height: u32) -> Option<(u32, u32, u32, u32)> {
    let (mut x, mut y, mut w, mut h) = (crop.x, crop.y, crop.width, crop.height);
    if ![x, y, w, h].iter().all(|v| v.is_finite()) {
        return None;
    }
    if w < 0.0 {
        x += w;
        w = -w;
    }
    if h < 0.0 {
        y += h;
        h = -h;
    }
    let x0 = x.floor().clamp(0.0, width as f64);
    let y0 = y.floor().clamp(0.0, height as f64);
    let x1 = (x + w).ceil().clamp(0.0, width as f64);
    let y1 = (y + h).ceil().clamp(0.0, height as f64);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some((x0 as u32, y0 as u32, (x1 - x0) as u32, (y1 - y0) as u32))
}

fn crop_raster(raster: Raster, crop: &Rect) -> Result<Raster, CmdError> {
    let (x, y, w, h) = snap_crop(crop, raster.width, raster.height)
        .ok_or_else(|| CmdError::invalid("crop is empty or outside the image"))?;
    if (x, y, w, h) == (0, 0, raster.width, raster.height) {
        return Ok(raster);
    }
    let stride = raster.width as usize * 4;
    let mut pixels = Vec::with_capacity(w as usize * h as usize * 4);
    for row in y..y + h {
        let start = row as usize * stride + x as usize * 4;
        pixels.extend_from_slice(&raster.pixels[start..start + w as usize * 4]);
    }
    Ok(Raster {
        width: w,
        height: h,
        pixels,
    })
}

/// Transparent margins added around the base image before annotations are drawn (the canvas grown by
/// annotations). Annotations and `crop` then arrive in padded coordinates.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Padding {
    #[serde(default)]
    pub left: u32,
    #[serde(default)]
    pub top: u32,
    #[serde(default)]
    pub right: u32,
    #[serde(default)]
    pub bottom: u32,
}

impl Padding {
    fn is_zero(&self) -> bool {
        *self == Padding::default()
    }
}

/// Size of an image of `width` x `height` after `pad`, or an error when it exceeds `max_pixels`.
fn padded_size(
    width: u32,
    height: u32,
    pad: Option<&Padding>,
    max_pixels: u64,
) -> Result<(u32, u32), CmdError> {
    let Some(p) = pad.filter(|p| !p.is_zero()) else {
        return Ok((width, height));
    };
    let w = u64::from(width) + u64::from(p.left) + u64::from(p.right);
    let h = u64::from(height) + u64::from(p.top) + u64::from(p.bottom);
    if w > u64::from(u32::MAX) || h > u64::from(u32::MAX) || w * h > max_pixels {
        return Err(CmdError::new(
            "too_large",
            format!("the grown canvas of {w}x{h} exceeds the limit of {max_pixels} pixels"),
        ));
    }
    Ok((w as u32, h as u32))
}

/// The raster on a transparent canvas grown by `pad` (unchanged when `pad` is absent or zero).
fn pad_raster(raster: Raster, pad: Option<&Padding>, max_pixels: u64) -> Result<Raster, CmdError> {
    let (w, h) = padded_size(raster.width, raster.height, pad, max_pixels)?;
    let Some(p) = pad.filter(|p| !p.is_zero()) else {
        return Ok(raster);
    };
    let mut pixels = vec![0u8; w as usize * h as usize * 4];
    let src_row = raster.width as usize * 4;
    let dst_row = w as usize * 4;
    for y in 0..raster.height as usize {
        let d = (y + p.top as usize) * dst_row + p.left as usize * 4;
        pixels[d..d + src_row].copy_from_slice(&raster.pixels[y * src_row..(y + 1) * src_row]);
    }
    Ok(Raster {
        width: w,
        height: h,
        pixels,
    })
}

pub(crate) struct Rendered {
    pub(crate) raster: Raster,
    pub(crate) render_ms: f64,
    pub(crate) warnings: Vec<String>,
}

/// Pad, render, verify redactions, then crop. Shared by export and copy.
pub(crate) fn render_pipeline(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> Result<Rendered, CmdError> {
    let mut raster = pad_raster(state.store.full_image(doc_id)?, pad, state.max_pixels)?;
    let t = Instant::now();
    let report = sc_annotate::render(
        raster.width,
        raster.height,
        &mut raster.pixels,
        annotations,
        state.fonts(),
    )
    .map_err(|e| CmdError::invalid(e.to_string()))?;
    let render_ms = t.elapsed().as_secs_f64() * 1e3;
    if !report.redactions_verified {
        return Err(CmdError::new(
            "redaction_failed",
            "a redaction could not be verified; nothing was written",
        ));
    }
    let raster = match crop {
        Some(c) => crop_raster(raster, c)?,
        None => raster,
    };
    Ok(Rendered {
        raster,
        render_ms,
        warnings: report.warnings,
    })
}

/// Output format named by the UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportKind {
    Png,
    Jpeg,
    Webp,
    Tiff,
    Bmp,
    /// OpenRaster: redactions burned into `Background`, other annotations on `Annotations`.
    Ora,
}

impl ExportKind {
    fn extensions(self) -> &'static [&'static str] {
        match self {
            Self::Png => &["png"],
            Self::Jpeg => &["jpg", "jpeg"],
            Self::Webp => &["webp"],
            Self::Tiff => &["tif", "tiff"],
            Self::Bmp => &["bmp"],
            Self::Ora => &["ora"],
        }
    }
}

/// Export settings from the export sheet. Absent: format from the extension, quality 90.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub format: ExportKind,
    /// 1..=100; JPEG and lossy WebP (default 90).
    pub quality: Option<u8>,
    /// WebP only: lossless instead of quality-based.
    pub lossless: Option<bool>,
    /// PNG only: at most 256 colours in a palette, for a much smaller file (like TinyPNG).
    pub compress: Option<bool>,
}

const DEFAULT_QUALITY: u8 = 90;

/// Picks the encoder: from `options` when given (the extension must belong to the format), else from the extension.
fn resolve_format(out: &Path, options: Option<&ExportOptions>) -> Result<ExportFormat, CmdError> {
    let Some(o) = options else {
        return sc_engine::export_format_for_path(out).ok_or_else(|| {
            CmdError::invalid(
                "unsupported export extension (use .png, .jpg, .jpeg, .webp, .tif, .tiff or .bmp)",
            )
        });
    };
    let ext = out
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !o.format.extensions().contains(&ext.as_str()) {
        return Err(CmdError::invalid(format!(
            "the file extension \".{ext}\" does not match the {:?} format",
            o.format
        )));
    }
    flat_format(o)
}

/// The flat encoder for `o` (everything but OpenRaster); validates the quality.
fn flat_format(o: &ExportOptions) -> Result<ExportFormat, CmdError> {
    let quality = o.quality.unwrap_or(DEFAULT_QUALITY);
    if !(1..=100).contains(&quality) {
        return Err(CmdError::invalid("quality must be between 1 and 100"));
    }
    Ok(match o.format {
        ExportKind::Png if o.compress == Some(true) => ExportFormat::PngCompressed,
        ExportKind::Png => ExportFormat::Png,
        ExportKind::Jpeg => ExportFormat::Jpeg { quality },
        ExportKind::Webp if o.lossless == Some(true) => ExportFormat::Webp { quality: None },
        ExportKind::Webp => ExportFormat::Webp {
            quality: Some(quality),
        },
        ExportKind::Tiff => ExportFormat::Tiff,
        ExportKind::Bmp => ExportFormat::Bmp,
        ExportKind::Ora => {
            return Err(CmdError::invalid(
                "OpenRaster is written by the layered exporter, not the flat encoder",
            ));
        }
    })
}

/// Writes an OpenRaster file: `Background` is the image with every redaction burned in
/// (verified like a flat export), `Annotations` holds the other annotations on a transparent
/// canvas. The crop applies to both layers.
fn export_ora_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    out_path: &str,
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> Result<ExportReport, CmdError> {
    let out = Path::new(out_path);
    if !out
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("ora"))
    {
        return Err(CmdError::invalid(
            "the file extension must be \".ora\" for the OpenRaster format",
        ));
    }
    let (doc, warnings, render_ms) = ora_document(state, doc_id, annotations, crop, pad)?;
    let (w, h) = (doc.width, doc.height);
    let t = Instant::now();
    sc_ora::write(&doc, out).map_err(ora_error)?;
    let encode_ms = t.elapsed().as_secs_f64() * 1e3;
    Ok(ExportReport {
        out_path: out_path.to_owned(),
        width: w,
        height: h,
        render_ms,
        encode_ms,
        bytes: std::fs::metadata(out)?.len(),
        redactions_verified: true,
        warnings,
    })
}

fn ora_error(e: sc_ora::OraError) -> CmdError {
    match e {
        sc_ora::OraError::Io(io) => CmdError::from(io),
        other => CmdError::new("io", other.to_string()),
    }
}

/// The two OpenRaster layers of an export: `Background` (redactions burned in and verified) and `Annotations`
/// (the rest on a transparent canvas), cropped. Also the render warnings and time.
fn ora_document(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> Result<(sc_ora::Document, Vec<String>, f64), CmdError> {
    let base = pad_raster(state.store.full_image(doc_id)?, pad, state.max_pixels)?;
    ora_layers(state, base, annotations, crop)
}

/// The OpenRaster layers of `base` with `annotations`: the background (redactions burned in) and the other annotations.
fn ora_layers(
    state: &AppState,
    mut base: Raster,
    annotations: &[Annotation],
    crop: Option<&Rect>,
) -> Result<(sc_ora::Document, Vec<String>, f64), CmdError> {
    let (redactions, others): (Vec<Annotation>, Vec<Annotation>) = annotations
        .iter()
        .cloned()
        .partition(|a| matches!(a, Annotation::Redaction { .. }));

    let (width, height) = (base.width, base.height);
    let t = Instant::now();
    let mut warnings = Vec::new();
    if !redactions.is_empty() {
        let report =
            sc_annotate::render(width, height, &mut base.pixels, &redactions, state.fonts())
                .map_err(|e| CmdError::invalid(e.to_string()))?;
        if !report.redactions_verified {
            return Err(CmdError::new(
                "redaction_failed",
                "a redaction could not be verified; nothing was written",
            ));
        }
        warnings.extend(report.warnings);
    }
    let overlay = if others.is_empty() {
        None
    } else {
        let mut pixels = vec![0u8; width as usize * height as usize * 4];
        // over the background: a magnifier shows it (with the redactions burned in), enlarged, in this layer
        let report = sc_annotate::render_over(
            width,
            height,
            &base.pixels,
            &mut pixels,
            &others,
            state.fonts(),
        )
        .map_err(|e| CmdError::invalid(e.to_string()))?;
        warnings.extend(report.warnings);
        Some(Raster {
            width,
            height,
            pixels,
        })
    };
    let render_ms = t.elapsed().as_secs_f64() * 1e3;
    let (base, overlay) = match crop {
        Some(c) => (
            crop_raster(base, c)?,
            overlay.map(|o| crop_raster(o, c)).transpose()?,
        ),
        None => (base, overlay),
    };
    let (w, h) = (base.width, base.height);

    let layer = |name: &str, r: Raster| -> Result<sc_ora::Layer, CmdError> {
        Ok(sc_ora::Layer {
            name: name.to_owned(),
            x: 0,
            y: 0,
            opacity: 1.0,
            visible: true,
            blend: sc_ora::Blend::Normal,
            foreign_op: None,
            image: sc_edit::RgbaImage::from_raw(r.width, r.height, r.pixels)
                .ok_or_else(|| CmdError::new("io", "image buffer has inconsistent size"))?,
        })
    };
    let mut layers = vec![layer("Background", base)?];
    if let Some(o) = overlay {
        layers.push(layer("Annotations", o)?);
    }
    let doc = sc_ora::Document {
        width: w,
        height: h,
        layers,
    };
    Ok((doc, warnings, render_ms))
}

// ---------------------------------------------------------------- editable documents (.skitchcraft)
//
// A `.skitchcraft` file is an OpenRaster file (so other apps show it, flattened into a background and an annotations
// layer, with redactions burned in) that also carries, under `skitchcraft/`, the picture itself (the original file:
// animations, quality and metadata kept; or a PNG of an edited picture) and every annotation as editable data.

const DOC_JSON: &str = "skitchcraft/document.json";
/// The newest `.skitchcraft` version this app reads. A document is written with the lowest version that can read
/// it ([`document_version`]), so an older app still opens every document it understands.
pub(crate) const DOC_VERSION: u32 = 3;

/// The `.skitchcraft` version of a document holding `annotations`: the highest version one of its kinds needs.
/// 3 with a magnifier, 2 with a spotlight, else 1. An app that only reads an older version does not know the
/// kind (it could neither draw nor save it) and refuses the file with "saved by a newer SkitchCraft"
/// ([`check_document_version`]).
pub(crate) fn document_version(annotations: &[Annotation]) -> u32 {
    annotations
        .iter()
        .map(|a| match a {
            Annotation::Magnifier { .. } => 3,
            Annotation::Spotlight { .. } => 2,
            _ => 1,
        })
        .max()
        .unwrap_or(1)
}

/// Refuses a document whose `version` is above `newest`, the newest one the reading app knows.
fn check_document_version(version: &serde_json::Value, newest: u32) -> Result<(), CmdError> {
    if version.as_u64().is_some_and(|n| n > u64::from(newest)) {
        return Err(CmdError::invalid(
            "this document was saved by a newer SkitchCraft; update to open it",
        ));
    }
    Ok(())
}
const MAX_DOC_JSON: u64 = 256 << 20;
const MAX_DOC_SOURCE: u64 = 4 << 30;

/// What `open_document` hands back: the picture (written to a temporary file) and its annotations and crop, as saved.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDocument {
    pub source_path: String,
    pub annotations: serde_json::Value,
    pub crop: serde_json::Value,
}

/// A safe file extension for the stored picture (letters and digits, short), PNG otherwise.
fn source_ext(name: &str) -> String {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .filter(|e| !e.is_empty() && e.len() <= 8 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| "png".into())
}

fn save_document_impl(
    state: &AppState,
    doc_id: u64,
    source_path: Option<&Path>,
    objects: &serde_json::Value,
    crop: Option<&Rect>,
    out: &Path,
) -> Result<(), CmdError> {
    let annotations: Vec<Annotation> =
        serde_json::from_value(objects.clone()).map_err(|e| CmdError::invalid(e.to_string()))?;
    // what other apps show: flattened layers, redactions burned in
    let (doc, _, _) = ora_document(state, doc_id, &annotations, crop, None)?;
    let (name, bytes) = match source_path {
        Some(p) => (
            p.file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("image")
                .to_owned(),
            std::fs::read(p)?,
        ),
        None => (
            "image.png".to_owned(),
            sc_engine::encode(
                &state.store.full_image(doc_id)?,
                sc_engine::ExportFormat::Png,
            )?,
        ),
    };
    let entry = format!("skitchcraft/source.{}", source_ext(&name));
    let json = serde_json::json!({
        "format": "skitchcraft",
        "version": document_version(&annotations),
        "app": format!("SkitchCraft {}", env!("CARGO_PKG_VERSION")),
        "source": { "entry": entry, "name": name },
        "annotations": objects,
        "crop": crop,
    });
    let json = serde_json::to_vec_pretty(&json).map_err(|e| CmdError::invalid(e.to_string()))?;
    sc_ora::write_with_extras(&doc, out, &[(DOC_JSON.to_owned(), json), (entry, bytes)])
        .map_err(ora_error)
}

/// The editable document of a full-sync share (SkitchCraft Cloud, docs/decisions.md D22), as the bytes of a
/// `.skitchcraft` file. Nothing hidden by a redaction may leave the computer: every annotation up to the last redaction
/// (the redactions and whatever lies under them) is burned into the picture, and that picture is checked on the
/// pixels of the file itself; the annotations above stay editable. The picture is stored as PNG (never the original
/// file, which could carry metadata). The spotlights share one dim layer (`sc_annotate`): when the spotlight it is
/// drawn at is among what is burned in, the layer is burned in with the hole of every spotlight, and no spotlight stays an object
/// (the copy would otherwise be darkened twice). Also answers the file's `.skitchcraft` version.
pub(crate) fn cloud_document_bytes(
    state: &AppState,
    doc_id: u64,
    objects: &serde_json::Value,
    crop: Option<&Rect>,
) -> Result<(Vec<u8>, u32), CmdError> {
    let list = objects
        .as_array()
        .ok_or_else(|| CmdError::invalid("the annotations are not a list"))?;
    let annotations: Vec<Annotation> =
        serde_json::from_value(objects.clone()).map_err(|e| CmdError::invalid(e.to_string()))?;
    if annotations.len() != list.len() {
        return Err(CmdError::invalid("the annotations could not all be read"));
    }
    let cut = annotations
        .iter()
        .rposition(|a| matches!(a, Annotation::Redaction { .. }))
        .map_or(0, |i| i + 1);
    let is_spotlight = |a: &Annotation| matches!(a, Annotation::Spotlight { .. });
    // the layer is where the first spotlight that can be drawn is (one that cannot be drawn does not count)
    let burn_spotlights = sc_annotate::dim_layer_at(&annotations).is_some_and(|at| at < cut);
    // what stays editable: everything above the last redaction, without the spotlights when their layer is burned in
    let kept: Vec<usize> = (cut..annotations.len())
        .filter(|&i| !(burn_spotlights && is_spotlight(&annotations[i])))
        .collect();
    let mut base = state.store.full_image(doc_id)?;
    if cut > 0 {
        let burned: Vec<Annotation> = annotations[..cut]
            .iter()
            .chain(
                annotations[cut..]
                    .iter()
                    .filter(|a| burn_spotlights && is_spotlight(a)),
            )
            .cloned()
            .collect();
        let report = sc_annotate::render(
            base.width,
            base.height,
            &mut base.pixels,
            &burned,
            state.fonts(),
        )
        .map_err(|e| CmdError::invalid(e.to_string()))?;
        if !report.redactions_verified {
            return Err(CmdError::new(
                "redaction_failed",
                "a redaction could not be verified; nothing was uploaded",
            ));
        }
    }
    let png = sc_engine::encode(&base, sc_engine::ExportFormat::Png)?;
    crate::publish::verify_upload(
        &crate::publish::Encoded {
            bytes: png.clone(),
            mime: "image/png",
            width: base.width,
            height: base.height,
        },
        &base,
    )?;
    let editable: Vec<Annotation> = kept.iter().map(|&i| annotations[i].clone()).collect();
    let version = document_version(&editable);
    let (doc, _, _) = ora_layers(state, base, &editable, crop)?;
    let entry = "skitchcraft/source.png".to_owned();
    let json = serde_json::json!({
        "format": "skitchcraft",
        "version": version,
        "app": format!("SkitchCraft {}", env!("CARGO_PKG_VERSION")),
        "source": { "entry": entry, "name": "image.png" },
        "annotations": serde_json::Value::Array(kept.iter().map(|&i| list[i].clone()).collect()),
        "crop": crop,
    });
    let json = serde_json::to_vec_pretty(&json).map_err(|e| CmdError::invalid(e.to_string()))?;
    let mut tag = [0u8; 8];
    getrandom::fill(&mut tag)
        .map_err(|e| CmdError::new("unavailable", format!("no random source: {e}")))?;
    let tag: String = tag.iter().map(|b| format!("{b:02x}")).collect();
    let out = std::env::temp_dir().join(format!("skitchcraft-cloud-{tag}.skitchcraft"));
    let written =
        sc_ora::write_with_extras(&doc, &out, &[(DOC_JSON.to_owned(), json), (entry, png)])
            .map_err(ora_error)
            .and_then(|()| Ok(std::fs::read(&out)?));
    let _ = std::fs::remove_file(&out);
    written.map(|bytes| (bytes, version))
}

pub(crate) fn open_document_impl(path: &Path) -> Result<OpenedDocument, CmdError> {
    let not_ours =
        || CmdError::invalid("this file was not saved by SkitchCraft (no editable objects in it)");
    let json = sc_ora::read_extra(path, DOC_JSON, MAX_DOC_JSON)
        .map_err(ora_error)?
        .ok_or_else(not_ours)?;
    let v: serde_json::Value = serde_json::from_slice(&json).map_err(|_| not_ours())?;
    if v["format"] != "skitchcraft" {
        return Err(not_ours());
    }
    check_document_version(&v["version"], DOC_VERSION)?;
    let entry = v["source"]["entry"].as_str().unwrap_or_default();
    // only the entry this app writes (no other path inside the file is read)
    if entry != format!("skitchcraft/source.{}", source_ext(entry)) {
        return Err(not_ours());
    }
    let bytes = sc_ora::read_extra(path, entry, MAX_DOC_SOURCE)
        .map_err(ora_error)?
        .ok_or_else(not_ours)?;
    // the picture goes to a temporary file named like the document, so the title shows the document's name
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("document");
    let stem: String = stem
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':'))
        .collect();
    let mut src = animation_copy_path(Path::new(&format!("{stem}.{}", source_ext(entry))))?;
    if src.file_name().is_none() {
        src.set_file_name("document.png");
    }
    std::fs::write(&src, bytes)?;
    // the engine names files by their canonical path (macOS temp folders sit behind a symlink): hand back that
    // spelling so the objects are found under the path the picture opens as
    let src = dunce::canonicalize(&src).unwrap_or(src);
    Ok(OpenedDocument {
        source_path: src.to_string_lossy().into_owned(),
        annotations: if v["annotations"].is_array() {
            v["annotations"].clone()
        } else {
            serde_json::json!([])
        },
        crop: v["crop"].clone(),
    })
}

/// Saves the picture and its annotations as an editable `.skitchcraft` document. `source_path` is the picture's
/// own file when it is unchanged (or an animation); otherwise the picture shown is stored as PNG.
#[tauri::command]
pub async fn save_document(
    state: Shared<'_>,
    doc_id: u64,
    source_path: Option<String>,
    annotations: serde_json::Value,
    crop: Option<Rect>,
    out_path: String,
) -> Result<(), CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        save_document_impl(
            &state,
            doc_id,
            source_path.as_deref().map(Path::new),
            &annotations,
            crop.as_ref(),
            Path::new(&out_path),
        )
    })
    .await
}

#[tauri::command]
pub async fn open_document(path: String) -> Result<OpenedDocument, CmdError> {
    blocking(move || open_document_impl(Path::new(&path))).await
}

fn export_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    out_path: &str,
    crop: Option<&Rect>,
    options: Option<&ExportOptions>,
    pad: Option<&Padding>,
) -> Result<ExportReport, CmdError> {
    let out = Path::new(out_path);
    if options.is_some_and(|o| o.format == ExportKind::Ora) {
        return export_ora_impl(state, doc_id, annotations, out_path, crop, pad);
    }
    let format = resolve_format(out, options)?;
    let Rendered {
        raster,
        render_ms,
        warnings,
    } = render_pipeline(state, doc_id, annotations, crop, pad)?;

    let t = Instant::now();
    let bytes = sc_engine::encode(&raster, format)?;
    let encode_ms = t.elapsed().as_secs_f64() * 1e3;

    let name = out.file_name().unwrap_or_default().to_string_lossy();
    let tmp = sc_savefile::temp_path(out, &format!("{name}.sc-tmp"));
    let written = std::fs::write(&tmp, &bytes).and_then(|()| sc_savefile::replace(&tmp, out));
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(ExportReport {
        out_path: out_path.to_owned(),
        width: raster.width,
        height: raster.height,
        render_ms,
        encode_ms,
        bytes: bytes.len() as u64,
        redactions_verified: true,
        warnings,
    })
}

#[tauri::command]
pub async fn export_flattened(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    out_path: String,
    crop: Option<Rect>,
    options: Option<ExportOptions>,
    pad: Option<Padding>,
) -> Result<ExportReport, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        export_impl(
            &state,
            doc_id,
            &annotations,
            &out_path,
            crop.as_ref(),
            options.as_ref(),
            pad.as_ref(),
        )
    })
    .await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    pub width: u32,
    pub height: u32,
    pub render_ms: f64,
    pub redactions_verified: bool,
    pub warnings: Vec<String>,
}

/// Renders (verifying redactions, then cropping) and returns the RGBA image and its report.
fn copy_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> Result<(Raster, CopyReport), CmdError> {
    let r = render_pipeline(state, doc_id, annotations, crop, pad)?;
    let report = CopyReport {
        width: r.raster.width,
        height: r.raster.height,
        render_ms: r.render_ms,
        redactions_verified: true,
        warnings: r.warnings,
    };
    Ok((r.raster, report))
}

#[tauri::command]
pub async fn copy_flattened(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    pad: Option<Padding>,
) -> Result<CopyReport, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let (raster, report) =
            copy_impl(&state, doc_id, &annotations, crop.as_ref(), pad.as_ref())?;
        write_clipboard(raster)?;
        Ok(report)
    })
    .await
}

/// Puts the pixels on the system clipboard as an image.
fn write_clipboard(raster: Raster) -> Result<(), CmdError> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| CmdError::new("io", format!("clipboard unavailable: {e}")))?;
    clipboard
        .set_image(arboard::ImageData {
            width: raster.width as usize,
            height: raster.height as usize,
            bytes: std::borrow::Cow::Owned(raster.pixels),
        })
        .map_err(|e| CmdError::new("io", format!("could not write to clipboard: {e}")))
}

#[tauri::command]
pub async fn engine_stats(state: Shared<'_>) -> Result<EngineStats, CmdError> {
    Ok(state.stats())
}

const PROGRESS_INTERVAL: Duration = Duration::from_millis(50);

/// Marks an edit as running and owns its cancel flag; cleared on drop.
struct EditGuard<'a> {
    state: &'a AppState,
    cancel: Arc<AtomicBool>,
}

impl<'a> EditGuard<'a> {
    fn acquire(state: &'a AppState) -> Result<Self, CmdError> {
        let mut slot = state.edit.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return Err(CmdError::new("busy", "another edit is still running"));
        }
        let cancel = Arc::new(AtomicBool::new(false));
        *slot = Some(cancel.clone());
        Ok(Self { state, cancel })
    }
}

impl Drop for EditGuard<'_> {
    fn drop(&mut self) {
        *self.state.edit.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditResult {
    pub summary: ImageSummary,
    pub notes: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
struct EditProgress<'a> {
    fraction: f32,
    stage: &'a str,
}

fn to_rgba(raster: Raster) -> Result<sc_edit::RgbaImage, CmdError> {
    sc_edit::RgbaImage::from_raw(raster.width, raster.height, raster.pixels)
        .ok_or_else(|| CmdError::new("io", "image buffer has inconsistent size"))
}

/// Runs `work` with the edit gate held (one edit at a time, cancellable), its progress sent to `window`.
fn with_edit_progress<T>(
    state: &AppState,
    window: &tauri::WebviewWindow,
    work: impl FnOnce(&sc_edit::Progress) -> Result<T, CmdError>,
) -> Result<T, CmdError> {
    let guard = EditGuard::acquire(state)?;
    let last_emit = Mutex::new(None::<Instant>);
    let report = |fraction: f32, stage: &str| {
        let mut last = last_emit.lock().unwrap_or_else(|e| e.into_inner());
        let due = last.is_none_or(|t| t.elapsed() >= PROGRESS_INTERVAL);
        if due {
            *last = Some(Instant::now());
            let _ = window.emit_to(
                window.label(),
                "edit-progress",
                EditProgress { fraction, stage },
            );
        }
    };
    let progress = sc_edit::Progress {
        report: &report,
        cancel: &guard.cancel,
    };
    work(&progress)
}

fn edit_impl(
    state: &AppState,
    window: &tauri::WebviewWindow,
    doc_id: u64,
    op: &sc_edit::EditOp,
    region: Option<&Rect>,
    region_shape: sc_edit::RegionShape,
) -> Result<EditResult, CmdError> {
    with_edit_progress(state, window, |progress| {
        let source = state
            .store
            .get(doc_id)
            .ok_or_else(|| CmdError::new("not_found", "image is not open"))?;
        let display_name = source.summary(true).file_name;
        let input = to_rgba(state.store.full_image(doc_id)?)?;
        let out = match region {
            Some(r) => sc_edit::apply_region_shaped(
                &input,
                op,
                sc_edit::Rect {
                    x: r.x,
                    y: r.y,
                    width: r.width,
                    height: r.height,
                },
                region_shape,
                state.max_pixels,
                progress,
            )?,
            None => sc_edit::apply(&input, op, state.max_pixels, progress)?,
        };
        let (width, height) = out.image.dimensions();
        let summary = state.store.insert_derived(
            Raster {
                width,
                height,
                pixels: out.image.into_raw(),
            },
            &display_name,
        )?;
        Ok(EditResult {
            summary,
            notes: out.notes,
        })
    })
}

#[tauri::command]
pub async fn edit_image(
    window: tauri::WebviewWindow,
    state: Shared<'_>,
    doc_id: u64,
    op: sc_edit::EditOp,
    region: Option<Rect>,
    region_shape: Option<sc_edit::RegionShape>,
) -> Result<EditResult, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        edit_impl(
            &state,
            &window,
            doc_id,
            &op,
            region.as_ref(),
            region_shape.unwrap_or_default(),
        )
    })
    .await
}

/// The result of an edit of an image annotation's pixels.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerEditResult {
    pub layer: ImageLayerData,
    pub notes: Vec<String>,
}

/// The picture of a `data:image/...;base64,...` URL (an image annotation's `src`).
fn decode_layer_src(src: &str) -> Result<Raster, CmdError> {
    use base64::Engine as _;
    let invalid = || CmdError::invalid("the layer is not an embedded picture");
    let (head, data) = src.split_once(',').ok_or_else(invalid)?;
    if !head.starts_with("data:image/") || !head.ends_with(";base64") {
        return Err(invalid());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|_| invalid())?;
    let (raster, _, _) = sc_engine::decode_bytes(&bytes, &sc_engine::DecodeOptions::default())?;
    Ok(raster)
}

fn edit_layer_impl(
    state: &AppState,
    window: &tauri::WebviewWindow,
    src: &str,
    op: &sc_edit::EditOp,
) -> Result<LayerEditResult, CmdError> {
    with_edit_progress(state, window, |progress| {
        let input = to_rgba(decode_layer_src(src)?)?;
        let out = sc_edit::apply(&input, op, state.max_pixels, progress)?;
        let (width, height) = out.image.dimensions();
        let layer = png_layer(&Raster {
            width,
            height,
            pixels: out.image.into_raw(),
        })?;
        Ok(LayerEditResult {
            layer,
            notes: out.notes,
        })
    })
}

/// Runs an image edit on the pixels of an image annotation (`src`, a data URL) and returns them as PNG data.
#[tauri::command]
pub async fn edit_layer(
    window: tauri::WebviewWindow,
    state: Shared<'_>,
    src: String,
    op: sc_edit::EditOp,
) -> Result<LayerEditResult, CmdError> {
    let state = state.inner().clone();
    blocking(move || edit_layer_impl(&state, &window, &src, &op)).await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentQuad {
    pub quad: Option<sc_edit::Quad>,
    pub confidence: f32,
}

#[tauri::command]
pub async fn detect_document(state: Shared<'_>, doc_id: u64) -> Result<DocumentQuad, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let img = to_rgba(state.store.full_image(doc_id)?)?;
        Ok(match sc_edit::detect_document(&img) {
            Some((quad, confidence)) => DocumentQuad {
                quad: Some(quad),
                confidence,
            },
            None => DocumentQuad {
                quad: None,
                confidence: 0.0,
            },
        })
    })
    .await
}

/// Crop to content: the box around what differs from the picture's plain background, or None.
#[tauri::command]
pub async fn content_bounds(
    state: Shared<'_>,
    doc_id: u64,
) -> Result<Option<sc_edit::Rect>, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let img = to_rgba(state.store.full_image(doc_id)?)?;
        Ok(sc_edit::content_bounds(&img))
    })
    .await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditCapabilities {
    pub remove_background: Vec<sc_edit::RemoveBackgroundMethod>,
    pub max_pixels: u64,
}

#[tauri::command]
pub fn edit_capabilities(state: Shared<'_>) -> EditCapabilities {
    EditCapabilities {
        remove_background: sc_edit::background_methods(),
        max_pixels: state.max_pixels,
    }
}

#[tauri::command]
pub fn cancel_edit(state: Shared<'_>) {
    let running = state.edit.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(flag) = running.as_ref() {
        flag.store(true, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sc_annotate::RedactionMethod;
    use sc_engine::ExportFormat;

    #[test]
    fn a_folder_that_may_not_be_read_is_permission_denied() {
        use std::io::{Error, ErrorKind};
        assert_eq!(
            listing_err(Error::from(ErrorKind::PermissionDenied)).code,
            "permission_denied"
        );
        assert_eq!(
            listing_err(Error::from(ErrorKind::NotFound)).code,
            "not_found"
        );
        assert_eq!(listing_err(Error::from(ErrorKind::Other)).code, "io");
    }

    #[test]
    fn openable_urls_are_web_or_mail_only() {
        for ok in ["https://a.b/c?d=1", "http://a.b", "mailto:me@a.b"] {
            assert!(openable_url(ok), "{ok}");
        }
        for bad in [
            "file:///x",
            "javascript:alert(1)",
            "https://a b",
            "https://",
            "mailto:",
            "-n https://x",
            "https://a\u{7}b",
            "https://a\"b",
        ] {
            assert!(!openable_url(bad), "{bad}");
        }
    }

    #[test]
    fn links_become_page_links_or_are_left_out() {
        let spec = |url: Option<&str>, page: Option<usize>| PdfLinkSpec {
            bbox: Rect {
                x: 30.0,
                y: 40.0,
                width: 5.0,
                height: 6.0,
            },
            url: url.map(str::to_owned),
            page,
        };
        let list = [
            spec(Some("https://a.b"), None),
            spec(Some("file:///x"), None),
            spec(Some("javascript:1"), Some(2)),
            spec(None, Some(3)),
            spec(None, None),
        ];
        assert!(link_outs(None, 0.0, 0.0).is_none());
        let out = link_outs(Some(&list), 10.0, 20.0).unwrap();
        assert_eq!(out.len(), 3);
        assert_eq!(out[0].target, sc_pdf::LinkTarget::Url("https://a.b".into()));
        assert_eq!(out[0].rect, [20.0, 20.0, 5.0, 6.0]);
        assert_eq!(out[1].target, sc_pdf::LinkTarget::Page(2));
        assert_eq!(out[2].target, sc_pdf::LinkTarget::Page(3));
        assert!(link_outs(Some(&[]), 0.0, 0.0).unwrap().is_empty());
    }

    fn setup() -> (tempfile::TempDir, AppState, u64) {
        let dir = tempfile::tempdir().unwrap();
        let pixels = [200u8, 100, 50, 255].repeat(64 * 64);
        let bytes = sc_engine::encode(
            &Raster {
                width: 64,
                height: 64,
                pixels,
            },
            ExportFormat::Png,
        )
        .unwrap();
        std::fs::write(dir.path().join("a.png"), bytes).unwrap();
        std::fs::write(dir.path().join("notes.txt"), "x").unwrap();
        let state = AppState::new(64 << 20);
        let (img, _) = state.store.open(&dir.path().join("a.png")).unwrap();
        let id = img.id;
        (dir, state, id)
    }

    fn redaction() -> Annotation {
        Annotation::Redaction {
            id: "r".into(),
            bounds: Rect {
                x: 8.0,
                y: 8.0,
                width: 16.0,
                height: 16.0,
            },
            method: RedactionMethod::Solid,
            shape: Default::default(),
        }
    }

    #[test]
    fn exports_with_verified_redaction() {
        let (dir, state, id) = setup();
        let out = dir.path().join("out.png");
        let rep = export_impl(
            &state,
            id,
            &[redaction()],
            out.to_str().unwrap(),
            None,
            None,
            None,
        )
        .unwrap();
        assert!(rep.redactions_verified);
        assert_eq!((rep.width, rep.height), (64, 64));
        assert!(!dir.path().join("out.png.sc-tmp").exists());
        let (r, _, _) = sc_engine::decode_file(&out, &Default::default()).unwrap();
        let px = |x: usize, y: usize| r.pixels[(y * 64 + x) * 4..][..4].to_vec();
        assert_eq!(px(10, 10), vec![0, 0, 0, 255]);
        assert_eq!(px(40, 40), vec![200, 100, 50, 255]);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn text_in_a_picture_is_recognised() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("words.png");
        let state = AppState::new(64 << 20);
        let mut pixels = vec![255u8; 900 * 200 * 4];
        let text: Annotation = serde_json::from_value(serde_json::json!({
            "kind": "text", "id": "t", "position": {"x": 30, "y": 40}, "content": "HELLO SKITCH",
            "color": {"r": 0, "g": 0, "b": 0, "a": 255}, "size": 90, "background": null,
            "outline": {"r": 0, "g": 0, "b": 0, "a": 0}
        }))
        .unwrap();
        sc_annotate::render(900, 200, &mut pixels, &[text], state.fonts()).unwrap();
        image::RgbaImage::from_raw(900, 200, pixels)
            .unwrap()
            .save(&src)
            .unwrap();
        let doc = state.store.open(&src).unwrap().0;
        let lines = recognize_text_impl(&state, doc.id).unwrap();
        let all: String = lines
            .iter()
            .map(|l| l.text.clone())
            .collect::<Vec<_>>()
            .join(" ");
        assert!(all.to_uppercase().contains("HELLO"), "recognised: {all:?}");
        let w = lines
            .iter()
            .flat_map(|l| &l.words)
            .find(|w| w.text.to_uppercase().contains("HELLO"))
            .unwrap();
        assert!(w.x < 300.0 && w.y < 150.0 && w.w > 50.0, "word box {w:?}");
    }

    #[test]
    fn pdf_page_names_and_paths() {
        assert_eq!(
            percent_decode("%2FUsers%2Fme%2FR%C3%A9sum%C3%A9.pdf"),
            "/Users/me/Résumé.pdf"
        );
        assert_eq!(pdf_page_name("/a/Report.pdf", 0), "Report p0001.png");
        assert!(is_pdf_page_picture(
            &pdf_pages_dir("/a/Report.pdf")
                .join(pdf_page_name("/a/Report.pdf", 0))
                .to_string_lossy()
        ));
        assert!(!is_pdf_page_picture("/a/Report.pdf"));
        assert!(!is_pdf_page_picture("/a/SkitchCraft-pdf.png"));
        let p = write_pdf_page_impl("/a/Report.pdf", 2, b"\x89PNG fake").unwrap();
        assert!(p.ends_with("Report p0003.png"));
        assert!(write_pdf_page_impl("/a/Report.pdf", 0, b"GIF89a").is_err());
        let _ = std::fs::remove_dir_all(pdf_pages_dir("/a/Report.pdf"));
    }

    #[test]
    fn cloud_documents_burn_in_redactions_and_what_lies_under_them() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("secret.png");
        let green = image::Rgba([10, 200, 30, 255]);
        image::RgbaImage::from_pixel(20, 10, green)
            .save(&src)
            .unwrap();
        let state = AppState::new(64 << 20);
        let opened = state.store.open(&src).unwrap().0;
        let objects = serde_json::json!([
            {"kind": "rect", "id": "under", "bounds": {"x": 12, "y": 1, "width": 4, "height": 4},
             "stroke": null, "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0},
            {"kind": "redaction", "id": "s", "bounds": {"x": 2, "y": 2, "width": 6, "height": 4}, "method": "solid"},
            {"kind": "rect", "id": "above", "bounds": {"x": 1, "y": 7, "width": 3, "height": 2},
             "stroke": null, "fill": {"r": 0, "g": 0, "b": 255, "a": 255}, "cornerRadius": 0, "extraField": "kept"}
        ]);
        let (bytes, version) =
            cloud_document_bytes(&state, opened.id, &objects, Some(&rc(0.0, 0.0, 18.0, 10.0)))
                .unwrap();
        assert_eq!(version, 1);
        let out = dir.path().join("Cloud.skitchcraft");
        std::fs::write(&out, &bytes).unwrap();
        let back = open_document_impl(&out).unwrap();
        // only what lies above the last redaction stays editable
        assert_eq!(back.annotations, serde_json::json!([objects[2].clone()]));
        assert_eq!(back.crop["width"], 18.0);
        let picture = image::open(&back.source_path).unwrap().to_rgba8();
        assert_eq!(
            (picture.width(), picture.height()),
            (20, 10),
            "the whole picture, as in the editor"
        );
        assert_ne!(
            *picture.get_pixel(4, 3),
            green,
            "the redaction is in the picture itself"
        );
        assert_eq!(
            picture.get_pixel(13, 2).0,
            [255, 0, 0, 255],
            "what lay under it is flattened too"
        );
        assert_eq!(
            *picture.get_pixel(1, 8),
            green,
            "what lies above stays an object"
        );
        // no annotation: the picture as it is, nothing burned in
        let (plain, _) =
            cloud_document_bytes(&state, opened.id, &serde_json::json!([]), None).unwrap();
        std::fs::write(&out, &plain).unwrap();
        let back = open_document_impl(&out).unwrap();
        assert_eq!(
            *image::open(&back.source_path)
                .unwrap()
                .to_rgba8()
                .get_pixel(4, 3),
            green
        );
    }

    #[test]
    fn editable_documents_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("shot.png");
        let img = image::RgbaImage::from_pixel(20, 10, image::Rgba([10, 200, 30, 255]));
        img.save(&src).unwrap();
        let original = std::fs::read(&src).unwrap();
        let state = AppState::new(64 << 20);
        let opened = state.store.open(&src).unwrap().0;
        let objects = serde_json::json!([
            {"kind": "rect", "id": "r", "bounds": {"x": 2, "y": 2, "width": 6, "height": 4},
             "stroke": null, "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0, "extraField": "kept"}
        ]);
        let out = dir.path().join("Report.skitchcraft");
        save_document_impl(
            &state,
            opened.id,
            Some(&src),
            &objects,
            Some(&rc(0.0, 0.0, 10.0, 10.0)),
            &out,
        )
        .unwrap();
        // other apps see an OpenRaster file
        assert_eq!(
            sc_ora::read(&out, &sc_ora::Limits::default())
                .unwrap()
                .document
                .width,
            10
        );
        let back = open_document_impl(&out).unwrap();
        assert_eq!(
            std::fs::read(&back.source_path).unwrap(),
            original,
            "the picture is kept byte for byte"
        );
        assert!(back.source_path.ends_with("Report.png"));
        let reopened = state.store.open(Path::new(&back.source_path)).unwrap().0;
        assert_eq!(
            reopened.summary(false).path,
            back.source_path,
            "objects are keyed by the path the picture opens as"
        );
        assert_eq!(
            back.annotations, objects,
            "objects come back as saved, unknown fields included"
        );
        assert_eq!(back.crop["width"], 10.0);
        // an ordinary OpenRaster file is refused clearly
        let plain = dir.path().join("plain.ora");
        sc_ora::write(
            &sc_ora::read(&out, &sc_ora::Limits::default())
                .unwrap()
                .document,
            &plain,
        )
        .unwrap();
        assert!(open_document_impl(&plain).is_err());
    }

    /// The `version` written in the `.skitchcraft` file at `path`.
    fn saved_version(path: &Path) -> u64 {
        let json = sc_ora::read_extra(path, DOC_JSON, MAX_DOC_JSON)
            .unwrap()
            .unwrap();
        serde_json::from_slice::<serde_json::Value>(&json).unwrap()["version"]
            .as_u64()
            .unwrap()
    }

    fn spotlight_json(id: &str, x: u32, y: u32) -> serde_json::Value {
        serde_json::json!({"kind": "spotlight", "id": id, "bounds": {"x": x, "y": y, "width": 6, "height": 6},
            "shape": "rect", "dim": 0.5})
    }

    #[test]
    fn documents_with_a_spotlight_are_version_2_and_the_others_stay_version_1() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("shot.png");
        image::RgbaImage::from_pixel(40, 20, image::Rgba([200, 200, 200, 255]))
            .save(&src)
            .unwrap();
        let state = AppState::new(64 << 20);
        let opened = state.store.open(&src).unwrap().0;
        let out = dir.path().join("Spot.skitchcraft");
        let objects = serde_json::json!([spotlight_json("s", 4, 4)]);
        save_document_impl(&state, opened.id, Some(&src), &objects, None, &out).unwrap();
        assert_eq!(saved_version(&out), 2);
        let back = open_document_impl(&out).unwrap();
        assert_eq!(back.annotations, objects, "the spotlight stays an object");
        // without a spotlight the file is one an older app still opens
        let plain = serde_json::json!([
            {"kind": "rect", "id": "r", "bounds": {"x": 2, "y": 2, "width": 6, "height": 4},
             "stroke": null, "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0}
        ]);
        save_document_impl(&state, opened.id, Some(&src), &plain, None, &out).unwrap();
        assert_eq!(saved_version(&out), 1);
        // a version this app does not know is refused with a clear message (what an older app answers to version 2)
        let doc = sc_ora::read(&out, &sc_ora::Limits::default())
            .unwrap()
            .document;
        let json = serde_json::json!({"format": "skitchcraft", "version": DOC_VERSION + 1, "annotations": []});
        let newer = dir.path().join("Newer.skitchcraft");
        sc_ora::write_with_extras(
            &doc,
            &newer,
            &[(DOC_JSON.to_owned(), serde_json::to_vec(&json).unwrap())],
        )
        .unwrap();
        let refused = open_document_impl(&newer).unwrap_err();
        assert!(refused.message.contains("newer SkitchCraft"), "{refused:?}");
    }

    #[test]
    fn cloud_documents_burn_in_the_dim_layer_with_every_spotlight() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("shot.png");
        let grey = image::Rgba([200, 200, 200, 255]);
        image::RgbaImage::from_pixel(40, 20, grey)
            .save(&src)
            .unwrap();
        let state = AppState::new(64 << 20);
        let opened = state.store.open(&src).unwrap().0;
        let redaction = serde_json::json!({"kind": "redaction", "id": "x",
            "bounds": {"x": 30, "y": 12, "width": 6, "height": 4}, "method": "solid"});
        let above = serde_json::json!({"kind": "rect", "id": "above", "bounds": {"x": 14, "y": 14, "width": 3, "height": 3},
            "stroke": null, "fill": {"r": 0, "g": 0, "b": 255, "a": 255}, "cornerRadius": 0});
        let out = dir.path().join("Cloud.skitchcraft");
        let picture = |bytes: &[u8]| {
            std::fs::write(&out, bytes).unwrap();
            let back = open_document_impl(&out).unwrap();
            let picture = image::open(&back.source_path).unwrap().to_rgba8();
            (back.annotations, picture)
        };
        // a spotlight under the redaction is burned in: the layer goes with it, with the hole of the other spotlight
        let objects = serde_json::json!([
            spotlight_json("a", 2, 2),
            redaction,
            above,
            spotlight_json("b", 20, 2)
        ]);
        let (bytes, version) = cloud_document_bytes(&state, opened.id, &objects, None).unwrap();
        let (annotations, burned) = picture(&bytes);
        assert_eq!(
            annotations,
            serde_json::json!([above]),
            "no spotlight stays"
        );
        assert_eq!(version, 1);
        assert_eq!(*burned.get_pixel(4, 4), grey, "the first spotlight's area");
        assert_eq!(*burned.get_pixel(22, 4), grey, "the second one's area");
        assert_eq!(
            burned.get_pixel(12, 10).0,
            [100, 100, 100, 255],
            "darkened once"
        );
        // spotlights above the redaction stay objects: the picture is not darkened, the file is version 2
        let objects = serde_json::json!([redaction, spotlight_json("a", 2, 2), above]);
        let (bytes, version) = cloud_document_bytes(&state, opened.id, &objects, None).unwrap();
        let (annotations, plain) = picture(&bytes);
        assert_eq!(annotations, serde_json::json!([objects[1].clone(), above]));
        assert_eq!(version, 2);
        assert_eq!(*plain.get_pixel(12, 10), grey);
        // a spotlight that cannot be drawn is not the layer: alone under the redaction it burns nothing in, and the
        // layer stays an object where it is drawn (over `above`, which it darkens)
        let bad = serde_json::json!({"kind": "spotlight", "id": "bad",
            "bounds": {"x": 0, "y": 0, "width": -5, "height": 5}, "dim": 0.2});
        let objects = serde_json::json!([bad, redaction, above, spotlight_json("a", 2, 2)]);
        let (bytes, version) = cloud_document_bytes(&state, opened.id, &objects, None).unwrap();
        let (annotations, plain) = picture(&bytes);
        assert_eq!(annotations, serde_json::json!([above, objects[3].clone()]));
        assert_eq!(version, 2);
        assert_eq!(*plain.get_pixel(12, 10), grey);
        assert_eq!(plain.get_pixel(32, 14).0, [0, 0, 0, 255], "the redaction");
    }

    fn magnifier_json(id: &str, source: [u32; 4], center: [u32; 2]) -> serde_json::Value {
        serde_json::json!({"kind": "magnifier", "id": id,
            "source": {"x": source[0], "y": source[1], "width": source[2], "height": source[3]},
            "center": {"x": center[0], "y": center[1]}, "zoom": 2, "shape": "rect", "pixelated": true,
            "stroke": {"color": {"r": 0, "g": 0, "b": 255, "a": 255}, "width": 0}})
    }

    #[test]
    fn documents_with_a_magnifier_are_version_3_and_each_kind_takes_the_lowest_version() {
        let ann =
            |v: &serde_json::Value| -> Annotation { serde_json::from_value(v.clone()).unwrap() };
        let magnifier = magnifier_json("m", [2, 2, 6, 6], [26, 10]);
        let spotlight = spotlight_json("s", 4, 4);
        let plain = serde_json::json!({"kind": "rect", "id": "r", "bounds": {"x": 2, "y": 2, "width": 6, "height": 4},
            "stroke": null, "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0});
        assert_eq!(document_version(&[]), 1);
        assert_eq!(document_version(&[ann(&plain)]), 1);
        assert_eq!(document_version(&[ann(&plain), ann(&spotlight)]), 2);
        assert_eq!(document_version(&[ann(&magnifier)]), 3);
        assert_eq!(
            document_version(&[ann(&spotlight), ann(&magnifier), ann(&plain)]),
            3
        );
        assert_eq!(DOC_VERSION, 3);

        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("shot.png");
        image::RgbaImage::from_pixel(40, 20, image::Rgba([200, 200, 200, 255]))
            .save(&src)
            .unwrap();
        let state = AppState::new(64 << 20);
        let opened = state.store.open(&src).unwrap().0;
        let out = dir.path().join("Loupe.skitchcraft");
        for (objects, version) in [
            (serde_json::json!([magnifier]), 3),
            (serde_json::json!([spotlight, magnifier]), 3),
            (serde_json::json!([spotlight]), 2),
            (serde_json::json!([plain]), 1),
            (serde_json::json!([]), 1),
        ] {
            save_document_impl(&state, opened.id, Some(&src), &objects, None, &out).unwrap();
            assert_eq!(saved_version(&out), version, "{objects}");
            let back = open_document_impl(&out).unwrap();
            assert_eq!(back.annotations, objects, "every object comes back");
        }
        // an app that reads version 2 at most (spotlights, no magnifier) refuses a version 3 file cleanly; it still
        // opens versions 1 and 2, and a file without a version
        let refused = check_document_version(&serde_json::json!(3), 2).unwrap_err();
        assert_eq!(refused.code, "invalid");
        assert!(refused.message.contains("newer SkitchCraft"), "{refused:?}");
        assert!(check_document_version(&serde_json::json!(2), 1).is_err());
        for readable in [
            serde_json::json!(1),
            serde_json::json!(2),
            serde_json::Value::Null,
        ] {
            assert!(check_document_version(&readable, 2).is_ok());
        }
        assert!(check_document_version(&serde_json::json!(3), DOC_VERSION).is_ok());
        assert!(check_document_version(&serde_json::json!(4), DOC_VERSION).is_err());
    }

    #[test]
    fn cloud_documents_never_show_in_a_magnifier_what_a_redaction_hides() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("shot.png");
        let grey = image::Rgba([200, 200, 200, 255]);
        let secret = image::Rgba([255, 0, 255, 255]);
        let mut shot = image::RgbaImage::from_pixel(60, 30, grey);
        for y in 4..10 {
            for x in 4..10 {
                shot.put_pixel(x, y, secret);
            }
        }
        shot.save(&src).unwrap();
        let state = AppState::new(64 << 20);
        let opened = state.store.open(&src).unwrap().0;
        let redaction = serde_json::json!({"kind": "redaction", "id": "x",
            "bounds": {"x": 4, "y": 4, "width": 6, "height": 6}, "method": "solid"});
        // the source (2, 2) 10 x 10 covers the redaction; the bubble is (30, 5) 20 x 20
        let magnifier = magnifier_json("m", [2, 2, 10, 10], [40, 15]);
        let out = dir.path().join("Cloud.skitchcraft");
        let picture = |bytes: &[u8]| {
            std::fs::write(&out, bytes).unwrap();
            let back = open_document_impl(&out).unwrap();
            let picture = image::open(&back.source_path).unwrap().to_rgba8();
            (back.annotations, picture)
        };
        let no_secret = |p: &image::RgbaImage| p.pixels().all(|c| *c != secret);
        let black = image::Rgba([0, 0, 0, 255]);
        // under the redaction in the list: burned into the picture with it, showing the redaction
        let objects = serde_json::json!([magnifier, redaction]);
        let (bytes, version) = cloud_document_bytes(&state, opened.id, &objects, None).unwrap();
        let (annotations, burned) = picture(&bytes);
        assert_eq!(
            annotations,
            serde_json::json!([]),
            "nothing stays an object"
        );
        assert_eq!(version, 1);
        assert!(no_secret(&burned));
        assert_eq!(*burned.get_pixel(6, 6), black, "the redaction");
        assert_eq!(*burned.get_pixel(40, 15), black, "the redaction, enlarged");
        assert_eq!(*burned.get_pixel(32, 7), grey, "around it, enlarged");
        // above the redaction: it stays an object (version 3), and the picture it will enlarge has the redaction
        let objects = serde_json::json!([redaction, magnifier]);
        let (bytes, version) = cloud_document_bytes(&state, opened.id, &objects, None).unwrap();
        let (annotations, plain) = picture(&bytes);
        assert_eq!(annotations, serde_json::json!([magnifier]));
        assert_eq!(version, 3);
        assert!(no_secret(&plain));
        assert_eq!(*plain.get_pixel(6, 6), black);
        assert_eq!(*plain.get_pixel(40, 15), grey, "not drawn into the picture");
        // the layers other apps read hold the bubble, with the redaction in it
        let read = sc_ora::read(&out, &sc_ora::Limits::default()).unwrap();
        assert!(read.document.layers.iter().all(|l| no_secret(&l.image)));
        let merged = sc_ora::composite(&read.document);
        assert_eq!(*merged.get_pixel(40, 15), black);
        assert!(no_secret(&merged));
    }

    #[test]
    fn a_magnifier_needs_the_pixels_of_every_frame() {
        let ann = |v: serde_json::Value| -> Annotation { serde_json::from_value(v).unwrap() };
        assert!(samples_pixels(&ann(magnifier_json(
            "m",
            [2, 2, 6, 6],
            [26, 10]
        ))));
        assert!(!samples_pixels(&ann(spotlight_json("s", 4, 4))));
    }

    #[test]
    fn every_frame_of_an_animation_shows_the_redaction_in_the_bubble_never_what_it_hides() {
        use image::AnimationDecoder;
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.gif");
        let grounds = [[0u8, 0, 255, 255], [0, 255, 0, 255], [255, 255, 0, 255]];
        let secret = image::Rgba([255, 0, 255, 255]);
        {
            let f = std::fs::File::create(&src).unwrap();
            let mut enc = image::codecs::gif::GifEncoder::new(f);
            let frames = grounds.map(|c| {
                let mut frame = image::RgbaImage::from_pixel(60, 30, image::Rgba(c));
                for y in 4..10 {
                    for x in 4..10 {
                        frame.put_pixel(x, y, secret);
                    }
                }
                image::Frame::from_parts(frame, 0, 0, image::Delay::from_numer_denom_ms(80, 1))
            });
            enc.encode_frames(frames).unwrap();
        }
        let ann = |v: serde_json::Value| -> Annotation { serde_json::from_value(v).unwrap() };
        // the source (2, 2) 10 x 10 covers the redaction; the bubble is (30, 5) 20 x 20. The magnifier comes first
        // in the list: the redaction is in its bubble all the same
        let magnifier = ann(magnifier_json("m", [2, 2, 10, 10], [40, 15]));
        let redaction = ann(serde_json::json!({"kind": "redaction", "id": "x",
            "bounds": {"x": 4, "y": 4, "width": 6, "height": 6}, "method": "solid"}));
        let state = AppState::new(64 << 20);
        let out = dir.path().join("b.gif");
        export_animated_impl(&state, &src, &[magnifier, redaction], None, &out).unwrap();
        let frames = image::codecs::gif::GifDecoder::new(std::io::BufReader::new(
            std::fs::File::open(&out).unwrap(),
        ))
        .unwrap()
        .into_frames()
        .collect_frames()
        .unwrap();
        assert_eq!(frames.len(), 3);
        // GIF quantizes: colours are compared with a margin
        let near =
            |p: [u8; 4], c: [u8; 4]| p.iter().zip(c).take(3).all(|(a, b)| a.abs_diff(b) < 60);
        for (f, ground) in frames.iter().zip(grounds) {
            let px = |x: u32, y: u32| f.buffer().get_pixel(x, y).0;
            assert!(
                near(px(6, 6), [0, 0, 0, 255]),
                "the redaction: {:?}",
                px(6, 6)
            );
            assert!(
                near(px(40, 15), [0, 0, 0, 255]),
                "the redaction, enlarged: {:?}",
                px(40, 15)
            );
            assert!(
                near(px(32, 7), ground),
                "this frame around it, enlarged: {:?}",
                px(32, 7)
            );
            assert!(near(px(55, 28), ground), "this frame: {:?}", px(55, 28));
            assert!(
                f.buffer().pixels().all(|p| !near(p.0, secret.0)),
                "what the redaction hides is on no frame, enlarged or not"
            );
        }
    }

    #[test]
    fn the_layer_over_a_pdf_page_that_keeps_its_text_shows_the_edited_line_in_a_bubble() {
        // the page (200) keeps its text: the line is written as text by the PDF writer, and the layer of annotations
        // holds the bubble. The bubble must show the line as edited (its paper, 250), not the page's old pixels
        let mut edit: PdfLineEdit = serde_json::from_value(serde_json::json!({
            "text": "New", "original": "Old", "box": {"x": 10, "y": 20, "width": 100, "height": 20},
            "baseline": 36, "x": 10, "size": 20, "color": {"r": 1, "g": 2, "b": 3, "a": 255},
            "paper": {"r": 250, "g": 250, "b": 250, "a": 255}, "bold": false, "italic": false
        }))
        .unwrap();
        edit.text.clear();
        let (w, h) = (160u32, 120u32);
        let ann = |v: serde_json::Value| -> Annotation { serde_json::from_value(v).unwrap() };
        // the source (20, 24) 10 x 10 lies in the line's box; the bubble is (90, 80) 20 x 20
        let magnifier = ann(magnifier_json("m", [20, 24, 10, 10], [100, 90]));
        let fonts = sc_annotate::FontSet::empty();
        let layer_over = |edits: &[PdfLineEdit]| {
            let mut page = [200u8, 200, 200, 255].repeat((w * h) as usize);
            let layer = pdf_overlay(
                w,
                h,
                &mut page,
                std::slice::from_ref(&magnifier),
                edits,
                &fonts,
            )
            .unwrap();
            move |x: u32, y: u32| {
                let i = ((y * w + x) * 4) as usize;
                [layer[i], layer[i + 1], layer[i + 2], layer[i + 3]]
            }
        };
        let px = layer_over(std::slice::from_ref(&edit));
        assert_eq!(px(100, 90), [250, 250, 250, 255], "the line, enlarged");
        assert_eq!(px(92, 82), [250, 250, 250, 255], "the line, enlarged");
        assert_eq!(
            px(25, 29),
            [0, 0, 0, 0],
            "the line itself is text of the page, not in the layer"
        );
        assert_eq!(px(80, 70), [0, 0, 0, 0], "beside the bubble");
        // without an edited line the bubble shows the page
        let px = layer_over(&[]);
        assert_eq!(px(100, 90), [200, 200, 200, 255]);
    }

    #[test]
    fn animations_rotate_by_any_angle_and_stay_animated() {
        use image::AnimationDecoder;
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.gif");
        {
            let f = std::fs::File::create(&src).unwrap();
            let mut enc = image::codecs::gif::GifEncoder::new(f);
            let frames = [[0u8, 0, 255, 255], [0, 255, 0, 255]].map(|c| {
                image::Frame::from_parts(
                    image::RgbaImage::from_pixel(40, 20, image::Rgba(c)),
                    0,
                    0,
                    image::Delay::from_numer_denom_ms(80, 1),
                )
            });
            enc.encode_frames(frames).unwrap();
        }
        let state = AppState::new(64 << 20);
        let out = edit_animation_impl(
            &state,
            &src,
            &sc_edit::EditOp::RotateAngle {
                degrees: 90.0,
                fill: sc_edit::AngleFill::Expand,
            },
        )
        .unwrap();
        let frames = image::codecs::gif::GifDecoder::new(std::io::BufReader::new(
            std::fs::File::open(&out).unwrap(),
        ))
        .unwrap()
        .into_frames()
        .collect_frames()
        .unwrap();
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[0].buffer().dimensions(), (20, 40));
        let tilted = edit_animation_impl(
            &state,
            &src,
            &sc_edit::EditOp::RotateAngle {
                degrees: 30.0,
                fill: sc_edit::AngleFill::Expand,
            },
        )
        .unwrap();
        assert!(sc_engine::probe_media(&tilted).is_some(), "still animated");
        let quad: sc_edit::Quad = serde_json::from_value(serde_json::json!([
            {"x": 4.0, "y": 0.0}, {"x": 36.0, "y": 0.0}, {"x": 40.0, "y": 20.0}, {"x": 0.0, "y": 20.0}
        ]))
        .unwrap();
        let warped =
            edit_animation_impl(&state, &src, &sc_edit::EditOp::Perspective { quad }).unwrap();
        assert!(
            sc_engine::probe_media(&warped).is_some(),
            "perspective keeps it animated"
        );
    }

    #[test]
    fn annotations_are_drawn_on_every_frame_of_an_animation() {
        use image::AnimationDecoder;
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.gif");
        {
            let f = std::fs::File::create(&src).unwrap();
            let mut enc = image::codecs::gif::GifEncoder::new(f);
            enc.set_repeat(image::codecs::gif::Repeat::Infinite)
                .unwrap();
            let frames = [[0u8, 0, 255, 255], [0, 255, 0, 255], [255, 255, 0, 255]].map(|c| {
                image::Frame::from_parts(
                    image::RgbaImage::from_pixel(40, 30, image::Rgba(c)),
                    0,
                    0,
                    image::Delay::from_numer_denom_ms(80, 1),
                )
            });
            enc.encode_frames(frames).unwrap();
        }
        let rect: Annotation = serde_json::from_value(serde_json::json!({
            "kind": "rect", "id": "r", "bounds": {"x": 5, "y": 5, "width": 30, "height": 20},
            "stroke": null, "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0
        }))
        .unwrap();
        let state = AppState::new(64 << 20);
        let out = dir.path().join("b.gif");
        export_animated_impl(&state, &src, &[rect], Some(&rc(0.0, 0.0, 40.0, 25.0)), &out).unwrap();
        let frames = image::codecs::gif::GifDecoder::new(std::io::BufReader::new(
            std::fs::File::open(&out).unwrap(),
        ))
        .unwrap()
        .into_frames()
        .collect_frames()
        .unwrap();
        assert_eq!(frames.len(), 3);
        for f in &frames {
            // cropped, and the filled rectangle is on every frame (GIF quantizes, so allow a margin)
            assert_eq!(f.buffer().dimensions(), (40, 25));
            let p = f.buffer().get_pixel(20, 15).0;
            assert!(p[0] > 200 && p[1] < 60 && p[2] < 60, "{p:?}");
        }
        // outside the rectangle each frame keeps its own colour
        assert!(frames[0].buffer().get_pixel(1, 1).0[2] > 200);
        assert!(frames[1].buffer().get_pixel(1, 1).0[1] > 200);
    }

    fn rc(x: f64, y: f64, w: f64, h: f64) -> Rect {
        Rect {
            x,
            y,
            width: w,
            height: h,
        }
    }

    #[test]
    fn annotates_every_frame_of_a_video_overlay_and_per_frame_paths_agree() {
        let Some(ff) = sc_engine::find_ffmpeg() else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.mov");
        let made = std::process::Command::new(ff)
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=160x120:rate=10",
            ])
            .args(["-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
            .arg(&src)
            .status()
            .is_ok_and(|s| s.success());
        if !made {
            eprintln!("skipped: ffmpeg could not make the clip");
            return;
        }
        let ann = |v: serde_json::Value| -> Annotation { serde_json::from_value(v).unwrap() };
        let fill = ann(serde_json::json!({
            "kind": "rect", "id": "r", "bounds": {"x": 10, "y": 10, "width": 50, "height": 40},
            "stroke": null, "fill": {"r": 255, "g": 0, "b": 0, "a": 255}, "cornerRadius": 0
        }));
        let solid = ann(serde_json::json!({
            "kind": "redaction", "id": "s", "bounds": {"x": 100, "y": 60, "width": 30, "height": 30},
            "method": "solid"
        }));
        let pixelate = ann(serde_json::json!({
            "kind": "redaction", "id": "p", "bounds": {"x": 100, "y": 10, "width": 40, "height": 40},
            "method": "pixelate"
        }));
        assert!(!samples_pixels(&fill) && !samples_pixels(&solid) && samples_pixels(&pixelate));
        let state = AppState::new(64 << 20);
        let crop = rc(0.0, 0.0, 151.0, 111.0);
        let mut fractions = Vec::new();
        let out = dir.path().join("overlay.mov");
        export_video_impl(
            &state,
            &src,
            &[fill.clone(), solid.clone()],
            Some(&crop),
            &out,
            &mut |f| {
                fractions.push(f);
                true
            },
        )
        .unwrap();
        assert!(fractions.last().is_some_and(|f| *f >= 1.0), "{fractions:?}");
        let poster = sc_engine::video_poster(&out).unwrap();
        // cropped (odd 151x111 trimmed to even), red fill and black redaction burned in
        assert_eq!(poster.dimensions(), (150, 110));
        let red = poster.get_pixel(30, 30).0;
        assert!(red[0] > 200 && red[1] < 60 && red[2] < 60, "{red:?}");
        let black = poster.get_pixel(115, 75).0;
        assert!(black[0] < 25 && black[1] < 25 && black[2] < 25, "{black:?}");

        // with a pixelate the frames are rendered one by one: same result for the painted parts
        let full = dir.path().join("full.mov");
        export_video_impl(
            &state,
            &src,
            &[fill, solid, pixelate],
            Some(&crop),
            &full,
            &mut |_| true,
        )
        .unwrap();
        let poster = sc_engine::video_poster(&full).unwrap();
        assert_eq!(poster.dimensions(), (150, 110));
        let red = poster.get_pixel(30, 30).0;
        assert!(red[0] > 200 && red[1] < 60 && red[2] < 60, "{red:?}");

        // cancel: an error, and nothing left behind
        let cancelled = dir.path().join("cancelled.mov");
        let err =
            export_video_impl(&state, &src, &[], None, &cancelled, &mut |_| false).unwrap_err();
        assert_eq!(err.code, "cancelled");
        assert!(!cancelled.exists());
    }

    #[test]
    fn snaps_crop_outward_and_clips() {
        assert_eq!(
            snap_crop(&rc(1.2, 2.7, 3.2, 4.0), 64, 64),
            Some((1, 2, 4, 5))
        );
        assert_eq!(
            snap_crop(&rc(-10.0, -5.0, 20.0, 10.0), 64, 64),
            Some((0, 0, 10, 5))
        );
        assert_eq!(
            snap_crop(&rc(60.5, 60.0, 100.0, 100.0), 64, 64),
            Some((60, 60, 4, 4))
        );
        assert_eq!(
            snap_crop(&rc(10.0, 10.0, -4.0, -2.0), 64, 64),
            Some((6, 8, 4, 2))
        );
        assert_eq!(snap_crop(&rc(70.0, 0.0, 5.0, 5.0), 64, 64), None);
        assert_eq!(snap_crop(&rc(5.0, 5.0, 0.0, 5.0), 64, 64), None);
        assert_eq!(snap_crop(&rc(f64::NAN, 5.0, 1.0, 5.0), 64, 64), None);
    }

    #[test]
    fn a_drag_out_file_is_made_again_only_when_its_picture_changed() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("clip.mp4");
        std::fs::write(&src, b"video").unwrap();
        let k = |crop: Option<&Rect>, name: &str| drag_key(&src, &[], crop, name).unwrap();
        let crop = Rect {
            x: 1.0,
            y: 2.0,
            width: 3.0,
            height: 4.0,
        };
        assert_eq!(k(None, "a.mp4"), k(None, "a.mp4"));
        assert_ne!(k(None, "a.mp4"), k(None, "b.mp4"));
        assert_ne!(k(None, "a.mp4"), k(Some(&crop), "a.mp4"));
        // another file content: another key; no file: none
        let before = k(None, "a.mp4");
        std::fs::write(&src, b"longer video").unwrap();
        assert_ne!(before, k(None, "a.mp4"));
        assert!(drag_key(&dir.path().join("gone.mp4"), &[], None, "a.mp4").is_none());
        // remembered while its file is there
        let out = dir.path().join("a.mp4");
        std::fs::write(&out, b"x").unwrap();
        let file = DragFile {
            path: out.to_string_lossy().into_owned(),
            icon: String::new(),
        };
        remember_drag(42, &file);
        assert_eq!(cached_drag(42).map(|f| f.path), Some(file.path.clone()));
        std::fs::remove_file(&out).unwrap();
        assert!(cached_drag(42).is_none());
    }

    #[test]
    fn padding_grows_the_canvas_with_transparent_pixels() {
        let (_d, state, id) = setup();
        let pad = Padding {
            left: 3,
            top: 2,
            right: 5,
            bottom: 1,
        };
        let r = render_pipeline(&state, id, &[], None, Some(&pad))
            .unwrap()
            .raster;
        assert_eq!((r.width, r.height), (72, 67));
        let px = |x: usize, y: usize| {
            let i = (y * 72 + x) * 4;
            r.pixels[i..i + 4].to_vec()
        };
        assert_eq!(px(0, 0), [0, 0, 0, 0]);
        assert_eq!(px(2, 10), [0, 0, 0, 0]);
        assert_eq!(px(3, 2), [200, 100, 50, 255]);
        assert_eq!(px(66, 65), [200, 100, 50, 255]);
        assert_eq!(px(67, 30), [0, 0, 0, 0]);
        assert_eq!(px(30, 66), [0, 0, 0, 0]);
        // crop in padded coordinates; zero pad = unchanged
        let c = render_pipeline(&state, id, &[], Some(&rc(0.0, 0.0, 10.0, 10.0)), Some(&pad))
            .unwrap()
            .raster;
        assert_eq!((c.width, c.height), (10, 10));
        let same = render_pipeline(&state, id, &[], None, Some(&Padding::default()))
            .unwrap()
            .raster;
        assert_eq!((same.width, same.height), (64, 64));
        // the grown canvas respects the pixel limit
        let huge = Padding {
            left: 0,
            top: 0,
            right: 1 << 30,
            bottom: 1 << 30,
        };
        assert_eq!(
            render_pipeline(&state, id, &[], None, Some(&huge))
                .err()
                .unwrap()
                .code,
            "too_large"
        );
    }

    #[test]
    fn padded_export_writes_the_grown_size() {
        let (dir, state, id) = setup();
        let out = dir.path().join("grown.png");
        let pad = Padding {
            left: 10,
            top: 0,
            right: 0,
            bottom: 6,
        };
        let rep = export_impl(
            &state,
            id,
            &[],
            out.to_str().unwrap(),
            None,
            None,
            Some(&pad),
        )
        .unwrap();
        assert_eq!((rep.width, rep.height), (74, 70));
        let ora = dir.path().join("grown.ora");
        let o = ExportOptions {
            format: ExportKind::Ora,
            quality: None,
            lossless: None,
            compress: None,
        };
        let rep = export_impl(
            &state,
            id,
            &[],
            ora.to_str().unwrap(),
            None,
            Some(&o),
            Some(&pad),
        )
        .unwrap();
        assert_eq!((rep.width, rep.height), (74, 70));
    }

    #[test]
    fn bmp_estimate_is_exact() {
        let (dir, state, id) = setup();
        let o = ExportOptions {
            format: ExportKind::Bmp,
            quality: None,
            lossless: None,
            compress: None,
        };
        let pad = Padding {
            left: 1,
            top: 0,
            right: 0,
            bottom: 0,
        };
        for (crop, pad) in [
            (None, None),
            (None, Some(pad)),
            (Some(rc(0.0, 0.0, 13.0, 7.0)), Some(pad)),
        ] {
            let out = dir.path().join("e.bmp");
            let rep = export_impl(
                &state,
                id,
                &[],
                out.to_str().unwrap(),
                crop.as_ref(),
                Some(&o),
                pad.as_ref(),
            )
            .unwrap();
            let est = estimate_impl(&state, id, &[], crop.as_ref(), &o, pad.as_ref()).unwrap();
            assert_eq!(est, rep.bytes);
        }
    }

    #[test]
    fn estimates_are_in_the_right_ballpark() {
        let (dir, state, id) = setup();
        for (format, lossless, compress) in [
            (ExportKind::Png, None, None),
            (ExportKind::Png, None, Some(true)),
            (ExportKind::Jpeg, None, None),
            (ExportKind::Webp, Some(true), None),
            (ExportKind::Webp, Some(false), None),
            (ExportKind::Tiff, None, None),
            (ExportKind::Ora, None, None),
        ] {
            let o = ExportOptions {
                format,
                quality: Some(80),
                lossless,
                compress,
            };
            let ext = format.extensions()[0];
            let out = dir.path().join(format!("e.{ext}"));
            let rep =
                export_impl(&state, id, &[], out.to_str().unwrap(), None, Some(&o), None).unwrap();
            let est = estimate_impl(&state, id, &[], None, &o, None).unwrap();
            // small pictures are encoded as they are, so the estimate is the real size (ORA: same layers)
            assert_eq!(est, rep.bytes, "{format:?}");
        }
    }

    #[test]
    fn large_estimates_scale_by_pixel_ratio() {
        assert_eq!(reduced_size(1000, 1000), (1000, 1000));
        let (w, h) = reduced_size(4000, 3000);
        assert!(u64::from(w) * u64::from(h) <= 1_000_000 + 4000, "{w}x{h}");
        assert_eq!(scale_bytes(100, 4_000_000, 1_000_000, 1.0), 400);
        assert_eq!(
            scale_bytes(100, 4_000_000, 1_000_000, 0.9),
            (100.0 * 4f64.powf(0.9)).round() as u64
        );
        assert_eq!(scale_bytes(100, 500, 500, 0.9), 100);
    }

    #[test]
    fn blank_documents_region_and_png_layers() {
        let (_d, state, id) = setup();
        // region_raster snaps outward and clips; empty is invalid
        let r = region_raster(
            &state,
            id,
            &rc(1.5, 1.5, 2.0, 2.0),
            sc_edit::RegionShape::Rect,
        )
        .unwrap();
        assert_eq!((r.width, r.height), (3, 3));
        assert_eq!(
            region_raster(
                &state,
                id,
                &rc(100.0, 100.0, 5.0, 5.0),
                sc_edit::RegionShape::Rect
            )
            .unwrap_err()
            .code,
            "invalid"
        );
        let layer = png_layer(&r).unwrap();
        assert!(layer.data_url.starts_with("data:image/png;base64,"));
        assert_eq!((layer.width, layer.height), (3, 3));
    }

    #[test]
    fn layer_sources_decode_back_to_their_pixels() {
        let raster = Raster {
            width: 2,
            height: 1,
            pixels: vec![255, 0, 0, 255, 0, 0, 255, 128],
        };
        let layer = png_layer(&raster).unwrap();
        let back = decode_layer_src(&layer.data_url).unwrap();
        assert_eq!((back.width, back.height), (2, 1));
        assert_eq!(back.pixels, raster.pixels);
        // the edit engine runs on it like on a picture
        let img = to_rgba(back).unwrap();
        let flip = sc_edit::EditOp::Flip {
            axis: sc_edit::FlipAxis::Horizontal,
        };
        let cancel = AtomicBool::new(false);
        let progress = sc_edit::Progress {
            report: &|_, _| {},
            cancel: &cancel,
        };
        let out = sc_edit::apply(&img, &flip, u64::MAX, &progress).unwrap();
        assert_eq!(out.image.into_raw(), vec![0, 0, 255, 128, 255, 0, 0, 255]);
        for bad in [
            "",
            "https://a.b/c.png",
            "data:text/plain;base64,aGk=",
            "data:image/png;base64,@@",
        ] {
            assert!(decode_layer_src(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_pictures_become_layers() {
        assert!(is_layer_image(Path::new("/a/b.PNG")));
        assert!(is_layer_image(Path::new("/a/b.svg")));
        assert!(!is_layer_image(Path::new("/a/b.pdf")));
        assert!(!is_layer_image(Path::new("/a/b.mp4")));
        assert!(!is_layer_image(Path::new("/a/b.txt")));
        assert!(!is_layer_image(Path::new("/a/folder")));
    }

    #[test]
    fn pipeline_crops_after_redaction() {
        let (_dir, state, id) = setup();
        let (r, rep) = copy_impl(
            &state,
            id,
            &[redaction()],
            Some(&rc(4.0, 4.0, 10.0, 10.0)),
            None,
        )
        .unwrap();
        assert_eq!((r.width, r.height), (10, 10));
        assert_eq!((rep.width, rep.height), (10, 10));
        assert!(rep.redactions_verified);
        let px = |x: usize, y: usize| r.pixels[(y * 10 + x) * 4..][..4].to_vec();
        assert_eq!(px(6, 6), vec![0, 0, 0, 255]); // redaction starts at (8,8) -> local (4,4)
        assert_eq!(px(0, 0), vec![200, 100, 50, 255]);
        let err = copy_impl(&state, id, &[], Some(&rc(100.0, 100.0, 5.0, 5.0)), None).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = copy_impl(&state, 999, &[], None, None).unwrap_err();
        assert_eq!(err.code, "not_found");
        // unverifiable solid redaction is refused
        let bad = Annotation::Redaction {
            id: "r".into(),
            bounds: rc(f64::NAN, 0.0, 1.0, 1.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        };
        assert_eq!(
            copy_impl(&state, id, &[bad], None, None).unwrap_err().code,
            "redaction_failed"
        );
    }

    #[test]
    fn export_errors() {
        let (dir, state, id) = setup();
        let bad = export_impl(
            &state,
            id,
            &[],
            dir.path().join("o.gif").to_str().unwrap(),
            None,
            None,
            None,
        );
        assert_eq!(bad.unwrap_err().code, "invalid");
        let missing = export_impl(
            &state,
            999,
            &[],
            dir.path().join("o.png").to_str().unwrap(),
            None,
            None,
            None,
        );
        assert_eq!(missing.unwrap_err().code, "not_found");
        assert!(!dir.path().join("o.png").exists());
    }

    impl ExportOptions {
        fn with_quality(mut self, q: u8) -> Self {
            self.quality = Some(q);
            self
        }
    }

    fn opts(format: ExportKind, quality: Option<u8>, lossless: Option<bool>) -> ExportOptions {
        ExportOptions {
            format,
            quality,
            lossless,
            compress: None,
        }
    }

    #[test]
    fn export_options_json_shape() {
        let o: ExportOptions =
            serde_json::from_str(r#"{"format":"webp","quality":70,"lossless":false}"#).unwrap();
        assert_eq!(o.format, ExportKind::Webp);
        assert_eq!((o.quality, o.lossless), (Some(70), Some(false)));
        let o: ExportOptions = serde_json::from_str(r#"{"format":"tiff"}"#).unwrap();
        assert_eq!(
            (o.format, o.quality, o.lossless),
            (ExportKind::Tiff, None, None)
        );
        assert!(serde_json::from_str::<ExportOptions>(r#"{"format":"gif"}"#).is_err());
    }

    #[test]
    fn export_options_validate_extension_and_quality() {
        let p = |n: &str| PathBuf::from(n);
        let ok = |n: &str, o: ExportOptions| resolve_format(&p(n), Some(&o)).unwrap();
        assert_eq!(
            ok("a.PNG", opts(ExportKind::Png, None, None)),
            ExportFormat::Png
        );
        let compressed: ExportOptions =
            serde_json::from_str(r#"{"format":"png","compress":true}"#).unwrap();
        assert_eq!(ok("a.png", compressed), ExportFormat::PngCompressed);
        assert_eq!(
            ok("a.jpeg", opts(ExportKind::Jpeg, Some(70), None)),
            ExportFormat::Jpeg { quality: 70 }
        );
        assert_eq!(
            ok("a.jpg", opts(ExportKind::Jpeg, None, None)),
            ExportFormat::Jpeg { quality: 90 }
        );
        assert_eq!(
            ok("a.webp", opts(ExportKind::Webp, Some(50), None)),
            ExportFormat::Webp { quality: Some(50) }
        );
        assert_eq!(
            ok("a.webp", opts(ExportKind::Webp, Some(50), Some(true))),
            ExportFormat::Webp { quality: None }
        );
        assert_eq!(
            ok("a.tif", opts(ExportKind::Tiff, None, None)),
            ExportFormat::Tiff
        );
        assert_eq!(
            ok("a.tiff", opts(ExportKind::Tiff, None, None)),
            ExportFormat::Tiff
        );
        assert_eq!(
            ok("a.bmp", opts(ExportKind::Bmp, None, None)),
            ExportFormat::Bmp
        );
        for (name, o) in [
            ("a.png", opts(ExportKind::Jpeg, None, None)),
            ("a.jpg", opts(ExportKind::Webp, None, None)),
            ("a", opts(ExportKind::Png, None, None)),
            ("a.png", opts(ExportKind::Png, None, None).with_quality(0)),
            (
                "a.jpg",
                opts(ExportKind::Jpeg, None, None).with_quality(101),
            ),
        ] {
            assert_eq!(
                resolve_format(&p(name), Some(&o)).unwrap_err().code,
                "invalid",
                "{name}"
            );
        }
        // Without options the extension decides.
        assert_eq!(
            resolve_format(&p("a.webp"), None).unwrap(),
            ExportFormat::Webp { quality: Some(90) }
        );
        assert_eq!(
            resolve_format(&p("a.gif"), None).unwrap_err().code,
            "invalid"
        );
    }

    #[test]
    fn exports_every_format_atomically() {
        let (dir, state, id) = setup();
        for (name, kind, lossless) in [
            ("o.jpg", ExportKind::Jpeg, None),
            ("o.webp", ExportKind::Webp, Some(true)),
            ("o2.webp", ExportKind::Webp, Some(false)),
            ("o.tif", ExportKind::Tiff, None),
            ("o.bmp", ExportKind::Bmp, None),
        ] {
            let out = dir.path().join(name);
            let o = opts(kind, Some(80), lossless);
            let rep =
                export_impl(&state, id, &[], out.to_str().unwrap(), None, Some(&o), None).unwrap();
            assert_eq!((rep.width, rep.height), (64, 64), "{name}");
            assert!(out.exists() && !dir.path().join(format!("{name}.sc-tmp")).exists());
            let (r, _, _) = sc_engine::decode_file(&out, &Default::default()).unwrap();
            assert_eq!((r.width, r.height), (64, 64), "{name}");
        }
        // A mismatched extension writes nothing.
        let out = dir.path().join("bad.png");
        let o = opts(ExportKind::Webp, None, None);
        let err =
            export_impl(&state, id, &[], out.to_str().unwrap(), None, Some(&o), None).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!out.exists());
    }

    #[test]
    fn lists_folder_for_file_and_dir() {
        let (dir, state, _) = setup();
        let f = dir.path().join("a.png");
        let l = list_folder_impl(&state, f.to_str().unwrap(), SortKey::Name).unwrap();
        assert_eq!(l.entries.len(), 1);
        assert_eq!(l.selected_index, Some(0));
        let l2 = list_folder_impl(&state, dir.path().to_str().unwrap(), SortKey::Name).unwrap();
        assert_eq!(l2.selected_index, None);
        assert!(l2.listing_id > l.listing_id);
        let err = list_folder_impl(&state, "/definitely/not/here", SortKey::Name).unwrap_err();
        assert_eq!(err.code, "not_found");
    }

    #[test]
    fn only_one_edit_at_a_time_and_cancel_is_per_edit() {
        let state = AppState::new(1 << 20);
        let first = EditGuard::acquire(&state).unwrap();
        assert_eq!(EditGuard::acquire(&state).err().unwrap().code, "busy");
        let first_flag = first.cancel.clone();
        drop(first);
        let second = EditGuard::acquire(&state).unwrap();
        // A cancel aimed at the first edit (stale flag) never reaches the second.
        first_flag.store(true, Ordering::SeqCst);
        assert!(!second.cancel.load(Ordering::SeqCst));
    }

    fn gradient_state() -> (tempfile::TempDir, AppState, u64) {
        let dir = tempfile::tempdir().unwrap();
        let (w, h) = (96usize, 80usize);
        let mut pixels = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&[(x * 2) as u8, (y * 3) as u8, 90, 255]);
            }
        }
        let bytes = sc_engine::encode(
            &Raster {
                width: w as u32,
                height: h as u32,
                pixels,
            },
            ExportFormat::Png,
        )
        .unwrap();
        std::fs::write(dir.path().join("g.png"), bytes).unwrap();
        let state = AppState::new(64 << 20);
        let (img, _) = state.store.open(&dir.path().join("g.png")).unwrap();
        let id = img.id;
        (dir, state, id)
    }

    fn mixed_annotations() -> Vec<Annotation> {
        use sc_annotate::{Color, Point, Stroke};
        vec![
            Annotation::Arrow {
                id: "a".into(),
                start: Point { x: 10.0, y: 70.0 },
                end: Point { x: 80.0, y: 20.0 },
                stroke: Stroke {
                    color: Color {
                        r: 220,
                        g: 30,
                        b: 30,
                        a: 255,
                    },
                    width: 6.0,
                },
                via: Some(Point { x: 40.0, y: 60.0 }),
                head: true,
                outline: Color::WHITE,
            },
            Annotation::Highlight {
                id: "h".into(),
                bounds: rc(30.0, 5.0, 50.0, 25.0),
                color: Color {
                    r: 255,
                    g: 230,
                    b: 0,
                    a: 110,
                },
                rotation: 0.0,
            },
            Annotation::Redaction {
                id: "r".into(),
                bounds: rc(8.0, 8.0, 20.0, 16.0),
                method: RedactionMethod::Solid,
                shape: Default::default(),
            },
        ]
    }

    fn ora_options() -> ExportOptions {
        ExportOptions {
            format: ExportKind::Ora,
            quality: None,
            lossless: None,
            compress: None,
        }
    }

    #[test]
    fn ora_composite_matches_flat_export_with_a_spotlight() {
        let (dir, state, id) = gradient_state();
        // over the arrow (darkened with the picture), under the highlight (left bright)
        let mut anns = mixed_annotations();
        anns.insert(
            1,
            Annotation::Spotlight {
                id: "s".into(),
                bounds: rc(50.0, 40.0, 30.0, 24.0),
                shape: sc_annotate::SpotlightShape::Ellipse,
                dim: 0.6,
                rotation: 20.0,
            },
        );
        let ora = dir.path().join("o.ora");
        let flat = dir.path().join("f.png");
        let rep = export_impl(
            &state,
            id,
            &anns,
            ora.to_str().unwrap(),
            None,
            Some(&ora_options()),
            None,
        )
        .unwrap();
        assert!(rep.redactions_verified);
        export_impl(&state, id, &anns, flat.to_str().unwrap(), None, None, None).unwrap();
        let (expected, _, _) = sc_engine::decode_file(&flat, &Default::default()).unwrap();
        let at = |x: usize, y: usize| &expected.pixels[(y * 96 + x) * 4..][..4];
        assert_eq!(at(65, 52), [130, 156, 90, 255], "inside the spotlight");
        assert_eq!(at(90, 75), [72, 90, 36, 255], "outside: darkened");
        assert_eq!(at(10, 10), [0, 0, 0, 255], "the redaction");

        let read = sc_ora::read(&ora, &sc_ora::Limits::default()).unwrap();
        // the dim layer is in the annotations layer, not burned into the picture
        let bg = &read.document.layers[0].image;
        assert_eq!(bg.get_pixel(90, 75).0, [180, 225, 90, 255]);
        let ov = &read.document.layers[1].image;
        assert_eq!(ov.get_pixel(90, 75).0, [0, 0, 0, 153]);
        assert_eq!(ov.get_pixel(65, 52).0, [0, 0, 0, 0]);
        let worst = |pixels: &[u8]| {
            pixels
                .iter()
                .zip(&expected.pixels)
                .map(|(a, b)| a.abs_diff(*b))
                .max()
                .unwrap()
        };
        let merged = sc_ora::composite(&read.document);
        let diff = worst(merged.as_raw());
        assert!(diff <= 2, "composite differs from flat export by {diff}");
        let (reopened, _, _) = sc_engine::decode_file(&ora, &Default::default()).unwrap();
        let diff = worst(&reopened.pixels);
        assert!(diff <= 2, "mergedimage differs from flat export by {diff}");
    }

    #[test]
    fn ora_composite_matches_flat_export_with_a_magnifier() {
        use sc_annotate::{Color, Point, Stroke};
        let (dir, state, id) = gradient_state();
        // over the arrow and the redaction (both enlarged in the bubble), under the highlight
        let mut anns = mixed_annotations();
        anns.insert(
            1,
            Annotation::Magnifier {
                id: "m".into(),
                source: rc(4.0, 4.0, 20.0, 16.0),
                center: Point { x: 60.0, y: 56.0 },
                zoom: 2.0,
                shape: sc_annotate::MagnifierShape::Rect,
                stroke: Stroke {
                    color: Color {
                        r: 0,
                        g: 0,
                        b: 255,
                        a: 255,
                    },
                    width: 3.0,
                },
                connector: true,
                pixelated: false,
                outline: Color::WHITE,
            },
        );
        let ora = dir.path().join("o.ora");
        let flat = dir.path().join("f.png");
        let rep = export_impl(
            &state,
            id,
            &anns,
            ora.to_str().unwrap(),
            None,
            Some(&ora_options()),
            None,
        )
        .unwrap();
        assert!(rep.redactions_verified);
        export_impl(&state, id, &anns, flat.to_str().unwrap(), None, None, None).unwrap();
        let (expected, _, _) = sc_engine::decode_file(&flat, &Default::default()).unwrap();
        let at = |x: usize, y: usize| &expected.pixels[(y * 96 + x) * 4..][..4];
        assert_eq!(at(10, 10), [0, 0, 0, 255], "the redaction");
        // the bubble is (40, 40) 40 x 32: the redaction (8, 8) 20 x 16 shows in it from (48, 48)
        assert_eq!(at(52, 50), [0, 0, 0, 255], "the redaction, enlarged");

        let read = sc_ora::read(&ora, &sc_ora::Limits::default()).unwrap();
        // the bubble is in the annotations layer, with the pixels of the background (redaction burned in) enlarged
        let bg = &read.document.layers[0].image;
        assert_eq!(bg.get_pixel(52, 50).0, [104, 150, 90, 255]);
        let ov = &read.document.layers[1].image;
        assert_eq!(ov.get_pixel(52, 50).0, [0, 0, 0, 255]);
        assert_eq!(ov.get_pixel(90, 75).0, [0, 0, 0, 0]);
        let worst = |pixels: &[u8]| {
            pixels
                .iter()
                .zip(&expected.pixels)
                .map(|(a, b)| a.abs_diff(*b))
                .max()
                .unwrap()
        };
        let merged = sc_ora::composite(&read.document);
        let diff = worst(merged.as_raw());
        assert!(diff <= 2, "composite differs from flat export by {diff}");
        let (reopened, _, _) = sc_engine::decode_file(&ora, &Default::default()).unwrap();
        let diff = worst(&reopened.pixels);
        assert!(diff <= 2, "mergedimage differs from flat export by {diff}");
    }

    #[test]
    fn ora_composite_matches_flat_export_and_burns_redactions() {
        let (dir, state, id) = gradient_state();
        let anns = mixed_annotations();
        let ora = dir.path().join("o.ora");
        let flat = dir.path().join("f.png");
        let rep = export_impl(
            &state,
            id,
            &anns,
            ora.to_str().unwrap(),
            None,
            Some(&ora_options()),
            None,
        )
        .unwrap();
        assert!(rep.redactions_verified);
        assert_eq!((rep.width, rep.height), (96, 80));
        assert!(rep.bytes > 0);
        export_impl(&state, id, &anns, flat.to_str().unwrap(), None, None, None).unwrap();

        let read = sc_ora::read(&ora, &sc_ora::Limits::default()).unwrap();
        let names: Vec<&str> = read
            .document
            .layers
            .iter()
            .map(|l| l.name.as_str())
            .collect();
        assert_eq!(names, ["Background", "Annotations"]);
        // The redaction is burned into the base layer.
        let bg = &read.document.layers[0].image;
        assert_eq!(bg.get_pixel(10, 10).0, [0, 0, 0, 255]);
        assert_eq!(bg.get_pixel(60, 60).0[..2], [120, 180]);
        // The overlay is transparent where nothing was drawn and has no redaction.
        let ov = &read.document.layers[1].image;
        assert_eq!(ov.get_pixel(10, 10).0, [0, 0, 0, 0]);
        assert!(ov.pixels().any(|p| p.0[3] > 0 && p.0[3] < 255));

        let merged = sc_ora::composite(&read.document);
        let (expected, _, _) = sc_engine::decode_file(&flat, &Default::default()).unwrap();
        assert_eq!((expected.width, expected.height), (96, 80));
        let mut worst = 0u8;
        for (a, b) in merged.as_raw().iter().zip(&expected.pixels) {
            worst = worst.max(a.abs_diff(*b));
        }
        assert!(worst <= 2, "composite differs from flat export by {worst}");
        // mergedimage.png is what the engine decodes when reopening.
        let (reopened, info, _) = sc_engine::decode_file(&ora, &Default::default()).unwrap();
        assert_eq!(info.format, "ora");
        let worst = reopened
            .pixels
            .iter()
            .zip(&expected.pixels)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        assert!(
            worst <= 2,
            "mergedimage differs from flat export by {worst}"
        );
    }

    #[test]
    fn ora_export_crops_both_layers() {
        let (dir, state, id) = gradient_state();
        let ora = dir.path().join("c.ora");
        let rep = export_impl(
            &state,
            id,
            &mixed_annotations(),
            ora.to_str().unwrap(),
            Some(&rc(5.0, 5.0, 40.0, 30.0)),
            Some(&ora_options()),
            None,
        )
        .unwrap();
        assert_eq!((rep.width, rep.height), (40, 30));
        let doc = sc_ora::read(&ora, &sc_ora::Limits::default())
            .unwrap()
            .document;
        assert_eq!((doc.width, doc.height), (40, 30));
        assert!(doc.layers.iter().all(|l| l.image.dimensions() == (40, 30)));
        // Redaction (8..28, 8..24) shifted by the crop origin.
        assert_eq!(doc.layers[0].image.get_pixel(10, 10).0, [0, 0, 0, 255]);
    }

    #[test]
    fn ora_export_without_other_annotations_has_one_layer() {
        let (dir, state, id) = gradient_state();
        let ora = dir.path().join("d.ora");
        export_impl(
            &state,
            id,
            &[],
            ora.to_str().unwrap(),
            None,
            Some(&ora_options()),
            None,
        )
        .unwrap();
        let doc = sc_ora::read(&ora, &sc_ora::Limits::default())
            .unwrap()
            .document;
        assert_eq!(doc.layers.len(), 1);
        assert_eq!(doc.layers[0].image.get_pixel(60, 60).0[..2], [120, 180]);
    }

    #[test]
    fn ora_export_refuses_wrong_extension_and_unverified_redaction() {
        let (dir, state, id) = gradient_state();
        let png = dir.path().join("x.png");
        let err = export_impl(
            &state,
            id,
            &[],
            png.to_str().unwrap(),
            None,
            Some(&ora_options()),
            None,
        )
        .unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!png.exists());

        let bad = Annotation::Redaction {
            id: "bad".into(),
            bounds: rc(f64::NAN, 0.0, 10.0, 10.0),
            method: RedactionMethod::Solid,
            shape: Default::default(),
        };
        let ora = dir.path().join("x.ora");
        let err = export_impl(
            &state,
            id,
            &[bad],
            ora.to_str().unwrap(),
            None,
            Some(&ora_options()),
            None,
        )
        .unwrap_err();
        assert_eq!(err.code, "redaction_failed");
        assert!(!ora.exists());
    }

    #[test]
    fn dimensions_sort_flows_through_list_folder() {
        let (dir, state, _) = setup();
        let small = sc_edit::RgbaImage::new(2, 2);
        small.save(dir.path().join("small.png")).unwrap();
        let l =
            list_folder_impl(&state, dir.path().to_str().unwrap(), SortKey::Dimensions).unwrap();
        let got: Vec<_> = l
            .entries
            .iter()
            .map(|e| (e.name.as_str(), e.width, e.height))
            .collect();
        assert_eq!(
            got,
            [
                ("small.png", Some(2), Some(2)),
                ("a.png", Some(64), Some(64))
            ]
        );
        let key: Option<SortKey> = serde_json::from_str("\"dimensions\"").unwrap();
        assert_eq!(key, Some(SortKey::Dimensions));
    }
}

// ---------------------------------------------------------------- native emoji + drag out

#[derive(Debug, Deserialize)]
pub struct NativeEmoji {
    pub glyph: String,
    /// Square PNG drawn by the platform's emoji font.
    pub png: Vec<u8>,
}

/// Stores the platform's rendering of emoji stickers so exports, copies and drags match the screen.
#[tauri::command]
pub fn register_native_emoji(items: Vec<NativeEmoji>) -> Result<(), CmdError> {
    for it in &items {
        sc_annotate::set_native_emoji(&it.glyph, &it.png).map_err(CmdError::invalid)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DragFile {
    /// The flattened image, written to a temporary folder.
    pub path: String,
    /// A small PNG preview shown under the pointer while dragging.
    pub icon: String,
}

/// Older drag folders are removed after this long (the receiving app has copied the file by then).
const DRAG_KEEP: Duration = Duration::from_secs(30 * 60);

fn drag_folder() -> Result<PathBuf, CmdError> {
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let root = std::env::temp_dir().join("SkitchCraft-drag");
    if let Ok(entries) = std::fs::read_dir(&root) {
        for e in entries.flatten() {
            let old = e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age > DRAG_KEEP);
            if old {
                let _ = std::fs::remove_dir_all(e.path());
            }
        }
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dir = root.join(format!(
        "{}-{stamp}-{}",
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Box-filtered preview no larger than `max` px on its longer side.
pub(crate) fn preview(r: &Raster, max: u32) -> Raster {
    let step = r.width.max(r.height).div_ceil(max).max(1);
    let (w, h) = (
        r.width.div_ceil(step).max(1),
        r.height.div_ceil(step).max(1),
    );
    let mut pixels = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        for x in 0..w {
            let mut acc = [0u32; 4];
            let mut n = 0u32;
            for sy in (y * step)..((y + 1) * step).min(r.height) {
                for sx in (x * step)..((x + 1) * step).min(r.width) {
                    let i = ((sy * r.width + sx) * 4) as usize;
                    for (a, v) in acc.iter_mut().zip(&r.pixels[i..i + 4]) {
                        *a += u32::from(*v);
                    }
                    n += 1;
                }
            }
            let o = ((y * w + x) * 4) as usize;
            for (k, a) in acc.iter().enumerate() {
                pixels[o + k] = (a / n.max(1)) as u8;
            }
        }
    }
    Raster {
        width: w,
        height: h,
        pixels,
    }
}

fn prepare_drag_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    file_name: &str,
    options: Option<&ExportOptions>,
    pad: Option<&Padding>,
) -> Result<DragFile, CmdError> {
    let name = Path::new(file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty() && !n.starts_with('.'))
        .unwrap_or("image.png")
        .to_owned();
    let dir = drag_folder()?;
    let out = dir.join(&name);
    let out_str = out
        .to_str()
        .ok_or_else(|| CmdError::invalid("temporary path is not valid UTF-8"))?
        .to_owned();
    export_impl(state, doc_id, annotations, &out_str, crop, options, pad)?;
    let rendered = render_pipeline(state, doc_id, annotations, crop, pad)?;
    let icon_bytes = sc_engine::encode(&preview(&rendered.raster, 160), ExportFormat::Png)?;
    let icon = dir.join(".drag-preview.png");
    std::fs::write(&icon, icon_bytes)?;
    Ok(DragFile {
        path: out_str,
        icon: icon.to_string_lossy().into_owned(),
    })
}

/// Writes the flattened image to a temporary file for dragging out to other apps.
#[tauri::command]
pub async fn prepare_drag(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    file_name: String,
    options: Option<ExportOptions>,
    pad: Option<Padding>,
) -> Result<DragFile, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        prepare_drag_impl(
            &state,
            doc_id,
            &annotations,
            crop.as_ref(),
            &file_name,
            options.as_ref(),
            pad.as_ref(),
        )
    })
    .await
}

/// Longest side of a screenshot attached to feedback: enough to read a dialog, small enough to send.
const FEEDBACK_IMAGE_MAX: u32 = 2000;

/// The flattened picture (annotations burnt in) as a base64 JPEG no larger than `FEEDBACK_IMAGE_MAX`, for the
/// feedback sheet.
#[tauri::command]
pub async fn feedback_image(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    pad: Option<Padding>,
) -> Result<String, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        use base64::Engine as _;
        let rendered = render_pipeline(&state, doc_id, &annotations, crop.as_ref(), pad.as_ref())?;
        let small = preview(&rendered.raster, FEEDBACK_IMAGE_MAX);
        let jpeg = sc_engine::encode(&small, ExportFormat::Jpeg { quality: 85 })?;
        Ok(base64::engine::general_purpose::STANDARD.encode(jpeg))
    })
    .await
}

// ---------------------------------------------------------------- layers, selection, blank documents, size estimate

/// PNG pixels for an image annotation: `dataUrl` is `data:image/png;base64,...`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageLayerData {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
}

/// PNG-encodes `raster` as a data URL.
pub(crate) fn png_layer(raster: &Raster) -> Result<ImageLayerData, CmdError> {
    use base64::Engine as _;
    let png = sc_engine::encode(raster, ExportFormat::Png)?;
    Ok(ImageLayerData {
        data_url: format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png)
        ),
        width: raster.width,
        height: raster.height,
    })
}

/// True when `path` is a picture that can become an image annotation: an image the app opens, not a PDF or a video.
fn is_layer_image(path: &Path) -> bool {
    let pdf = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    sc_folder::is_supported(path) && !pdf && !sc_engine::is_annotatable_video(path)
}

/// The picture in the file at `path` as PNG data for an image annotation (a dropped or pasted file);
/// `Ok(None)` when the file is not a picture (a PDF, a video, a folder, another kind of file).
#[tauri::command]
pub async fn image_file_layer(path: String) -> Result<Option<ImageLayerData>, CmdError> {
    blocking(move || {
        let path = Path::new(&path);
        if !path.is_file() || !is_layer_image(path) {
            return Ok(None);
        }
        let (raster, _, _) = sc_engine::decode_file(path, &sc_engine::DecodeOptions::default())?;
        png_layer(&raster).map(Some)
    })
    .await
}

fn region_raster(
    state: &AppState,
    doc_id: u64,
    rect: &Rect,
    shape: sc_edit::RegionShape,
) -> Result<Raster, CmdError> {
    let raster = state.store.full_image(doc_id)?;
    let mut out = crop_raster(raster, rect)
        .map_err(|_| CmdError::invalid("the selection is empty or outside the image"))?;
    sc_edit::mask_to_shape(&mut out.pixels, out.width, out.height, shape);
    Ok(out)
}

/// The base-image pixels of `rect` (snapped outward, clipped) as PNG data; annotations are not included.
#[tauri::command]
pub async fn region_image(
    state: Shared<'_>,
    doc_id: u64,
    rect: Rect,
    shape: Option<sc_edit::RegionShape>,
) -> Result<ImageLayerData, CmdError> {
    let state = state.inner().clone();
    let shape = shape.unwrap_or_default();
    blocking(move || png_layer(&region_raster(&state, doc_id, &rect, shape)?)).await
}

/// Copies the base-image pixels of `rect` (only those inside `shape`: an ellipse leaves the corners
/// transparent) to the system clipboard.
#[tauri::command]
pub async fn copy_region(
    state: Shared<'_>,
    doc_id: u64,
    rect: Rect,
    shape: Option<sc_edit::RegionShape>,
) -> Result<(), CmdError> {
    let state = state.inner().clone();
    let shape = shape.unwrap_or_default();
    blocking(move || write_clipboard(region_raster(&state, doc_id, &rect, shape)?)).await
}

/// Puts `text` on the system clipboard (annotations copied as objects travel as marked text).
#[tauri::command]
pub async fn write_clipboard_text(text: String) -> Result<(), CmdError> {
    blocking(move || {
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| CmdError::new("io", format!("clipboard unavailable: {e}")))?;
        clipboard
            .set_text(text)
            .map_err(|e| CmdError::new("io", format!("could not write to clipboard: {e}")))
    })
    .await
}

/// The clipboard's text, or `None` when it holds none.
#[tauri::command]
pub async fn read_clipboard_text() -> Result<Option<String>, CmdError> {
    blocking(move || {
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| CmdError::new("io", format!("clipboard unavailable: {e}")))?;
        Ok(clipboard.get_text().ok())
    })
    .await
}

/// Largest side of a new blank document.
const MAX_BLANK_SIDE: u32 = 20_000;

/// Registers a blank picture as a derived document named "SkitchCraft-<date and time>" (the name Save proposes).
#[tauri::command]
pub async fn new_blank_document(
    state: Shared<'_>,
    width: u32,
    height: u32,
    background: String,
) -> Result<ImageSummary, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        if !(1..=MAX_BLANK_SIDE).contains(&width) || !(1..=MAX_BLANK_SIDE).contains(&height) {
            return Err(CmdError::invalid(format!(
                "a new picture must be 1 to {MAX_BLANK_SIDE} px on each side"
            )));
        }
        let fill = match background.as_str() {
            "white" => 255u8,
            "transparent" => 0u8,
            other => {
                return Err(CmdError::invalid(format!(
                    "unknown background \"{other}\" (use \"white\" or \"transparent\")"
                )));
            }
        };
        if u64::from(width) * u64::from(height) > state.max_pixels {
            return Err(CmdError::new(
                "too_large",
                format!(
                    "{width}x{height} exceeds the limit of {} pixels",
                    state.max_pixels
                ),
            ));
        }
        let pixels = vec![fill; width as usize * height as usize * 4];
        let name = format!("SkitchCraft-{}", sc_capture::local_timestamp());
        Ok(state.store.insert_derived(
            Raster {
                width,
                height,
                pixels,
            },
            &name,
        )?)
    })
    .await
}

/// Estimates are computed on a copy of at most this many pixels.
const ESTIMATE_PIXELS: u64 = 1_000_000;

/// Exact size of a BMP written by the flat encoder (24-bit, 54-byte header, rows padded to 4 bytes).
fn bmp_size(width: u32, height: u32) -> u64 {
    let row = (u64::from(width) * 3).div_ceil(4) * 4;
    54 + row * u64::from(height)
}

fn reduced_size(width: u32, height: u32) -> (u32, u32) {
    let px = u64::from(width) * u64::from(height);
    if px <= ESTIMATE_PIXELS {
        return (width, height);
    }
    let k = (ESTIMATE_PIXELS as f64 / px as f64).sqrt();
    (
        ((f64::from(width) * k).round() as u32).max(1),
        ((f64::from(height) * k).round() as u32).max(1),
    )
}

fn downscale(raster: Raster, w: u32, h: u32) -> Result<Raster, CmdError> {
    if (w, h) == (raster.width, raster.height) {
        return Ok(raster);
    }
    let img = sc_edit::RgbaImage::from_raw(raster.width, raster.height, raster.pixels)
        .ok_or_else(|| CmdError::new("io", "image buffer has inconsistent size"))?;
    let small = image::imageops::resize(&img, w, h, image::imageops::FilterType::Triangle);
    Ok(Raster {
        width: w,
        height: h,
        pixels: small.into_raw(),
    })
}

/// The flattened export raster reduced for estimation, with the pixel count of the full one.
struct Reduced {
    raster: Raster,
    full_pixels: u64,
}

/// The last reduced render (one entry at most), so changing only the format or quality in the export sheet re-encodes
/// without rendering again. The lock is held across the render, so rapid format switches queue behind the first
/// full-resolution render and then hit its cache instead of rendering in parallel.
static ESTIMATE_CACHE: Mutex<Option<(u64, Arc<Reduced>)>> = Mutex::new(None);

fn estimate_key(
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    doc_id.hash(&mut h);
    if let Ok(j) = serde_json::to_string(annotations) {
        j.hash(&mut h);
    }
    if let Some(c) = crop {
        [c.x, c.y, c.width, c.height].map(f64::to_bits).hash(&mut h);
    }
    pad.copied().unwrap_or_default().hash(&mut h);
    h.finish()
}

fn reduced_render(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> Result<Arc<Reduced>, CmdError> {
    let mut key = estimate_key(doc_id, annotations, crop, pad);
    if let Some(d) = state.store.get(doc_id) {
        // ids are unique per store, but a different picture must never reuse a render
        let info = d.summary(true);
        key ^= (u64::from(info.width) << 32 | u64::from(info.height))
            .wrapping_mul(0x9E37_79B9_7F4A_7C15);
    }
    let mut cache = ESTIMATE_CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((k, r)) = cache.as_ref()
        && *k == key
    {
        return Ok(r.clone());
    }
    *cache = None; // never keep a stale render while (or if) a new one fails
    let raster = render_pipeline(state, doc_id, annotations, crop, pad)?.raster;
    let full_pixels = u64::from(raster.width) * u64::from(raster.height);
    let (w, h) = reduced_size(raster.width, raster.height);
    let reduced = Arc::new(Reduced {
        raster: downscale(raster, w, h)?,
        full_pixels,
    });
    *cache = Some((key, reduced.clone()));
    Ok(reduced)
}

/// Size of an OpenRaster file: both layers reduced like the flat estimate, written to a temporary file.
fn estimate_ora(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    pad: Option<&Padding>,
) -> Result<u64, CmdError> {
    let (mut doc, _, _) = ora_document(state, doc_id, annotations, crop, pad)?;
    let full_pixels = u64::from(doc.width) * u64::from(doc.height);
    let (w, h) = reduced_size(doc.width, doc.height);
    if (w, h) != (doc.width, doc.height) {
        for layer in &mut doc.layers {
            layer.image =
                image::imageops::resize(&layer.image, w, h, image::imageops::FilterType::Triangle);
        }
        doc.width = w;
        doc.height = h;
    }
    let tmp = drag_folder()?.join("estimate.ora");
    let written = sc_ora::write(&doc, &tmp).map_err(ora_error);
    let len = std::fs::metadata(&tmp).map(|m| m.len());
    if let Some(dir) = tmp.parent() {
        let _ = std::fs::remove_dir_all(dir);
    }
    written?;
    Ok(scale_bytes(
        len?,
        full_pixels,
        u64::from(w) * u64::from(h),
        0.9,
    ))
}

fn scale_bytes(bytes: u64, full_pixels: u64, small_pixels: u64, exponent: f64) -> u64 {
    if small_pixels == 0 || full_pixels <= small_pixels {
        return bytes;
    }
    let ratio = full_pixels as f64 / small_pixels as f64;
    (bytes as f64 * ratio.powf(exponent)).round() as u64
}

fn estimate_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    options: &ExportOptions,
    pad: Option<&Padding>,
) -> Result<u64, CmdError> {
    if options.format == ExportKind::Ora {
        return estimate_ora(state, doc_id, annotations, crop, pad);
    }
    let format = flat_format(options)?;
    if matches!(format, ExportFormat::Bmp) {
        // exact: the final size follows from the document, pad and crop without rendering
        let info = state
            .store
            .get(doc_id)
            .ok_or_else(|| CmdError::new("not_found", "image is not open"))?
            .summary(false);
        let (w, h) = padded_size(info.width, info.height, pad, state.max_pixels)?;
        let (w, h) = match crop {
            Some(c) => snap_crop(c, w, h)
                .map(|(_, _, w, h)| (w, h))
                .ok_or_else(|| CmdError::invalid("crop is empty or outside the image"))?,
            None => (w, h),
        };
        return Ok(bmp_size(w, h));
    }
    let reduced = reduced_render(state, doc_id, annotations, crop, pad)?;
    let bytes = sc_engine::encode(&reduced.raster, format)?.len() as u64;
    let small = u64::from(reduced.raster.width) * u64::from(reduced.raster.height);
    let exponent = match format {
        ExportFormat::Png | ExportFormat::PngCompressed | ExportFormat::Webp { quality: None } => {
            0.9
        }
        _ => 1.0,
    };
    Ok(scale_bytes(bytes, reduced.full_pixels, small, exponent))
}

/// Estimated size in bytes of `export_flattened` with the same arguments (exact for BMP).
#[tauri::command]
pub async fn estimate_export(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    options: ExportOptions,
    pad: Option<Padding>,
) -> Result<u64, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        estimate_impl(
            &state,
            doc_id,
            &annotations,
            crop.as_ref(),
            &options,
            pad.as_ref(),
        )
    })
    .await
}

// ---------------------------------------------------------------- animated images and videos

/// A file the media viewer shows (animated image, video, AVIF).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub path: String,
    pub file_name: String,
    pub file_size: u64,
    #[serde(flatten)]
    pub probe: sc_engine::MediaProbe,
}

/// What the media viewer would open for `path`, or null when the image engine opens it.
#[tauri::command]
pub async fn probe_media(path: String) -> Result<Option<sc_engine::MediaProbe>, CmdError> {
    blocking(move || Ok(sc_engine::probe_media(Path::new(&path)))).await
}

/// Opens `path` in the media viewer: lets the web view read that one file (asset protocol) and describes it.
#[tauri::command]
pub async fn open_media(app: tauri::AppHandle, path: String) -> Result<MediaInfo, CmdError> {
    use tauri::Manager;
    let p = PathBuf::from(&path);
    let probe = blocking({
        let p = p.clone();
        move || {
            sc_engine::probe_media(&p)
                .ok_or_else(|| CmdError::new("unsupported", "not an animation or a video"))
        }
    })
    .await?;
    let meta = std::fs::metadata(&p)?;
    app.asset_protocol_scope()
        .allow_file(&p)
        .map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(MediaInfo {
        file_name: p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("media")
            .to_owned(),
        path,
        file_size: meta.len(),
        probe,
    })
}

/// Saves a rotated / flipped copy of `path` to `out_path` (same format).
#[tauri::command]
pub async fn save_media(
    path: String,
    out_path: String,
    transform: sc_engine::MediaTransform,
) -> Result<(), CmdError> {
    blocking(move || {
        sc_engine::save_media_transformed(Path::new(&path), Path::new(&out_path), transform)?;
        Ok(())
    })
    .await
}

/// Drag out of a media file: the file itself, or a rotated / flipped copy in a temporary folder.
#[tauri::command]
pub async fn prepare_media_drag(
    path: String,
    transform: sc_engine::MediaTransform,
) -> Result<DragFile, CmdError> {
    blocking(move || {
        let src = PathBuf::from(&path);
        let name = src
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("media")
            .to_owned();
        let dir = drag_folder()?;
        let file = if transform.is_identity() {
            src.clone()
        } else {
            let out = dir.join(&name);
            sc_engine::save_media_transformed(&src, &out, transform)?;
            out
        };
        let icon = dir.join(".drag-preview.png");
        std::fs::write(&icon, include_bytes!("../icons/128x128.png"))?;
        Ok(DragFile {
            path: file.to_string_lossy().into_owned(),
            icon: icon.to_string_lossy().into_owned(),
        })
    })
    .await
}

// ---------------------------------------------------------------- annotating animations

/// Draws `annotations` on every frame of the animated GIF / APNG / WebP `source` (then crops), writing `out` in the
/// same format. A redaction that cannot be verified on any frame fails the whole export.
fn export_animated_impl(
    state: &AppState,
    source: &Path,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    out: &Path,
) -> Result<(), CmdError> {
    if sc_engine::is_annotatable_video(source) {
        return export_video_impl(state, source, annotations, crop, out, &mut |_| true);
    }
    let fonts = state.fonts();
    let as_engine = |e: CmdError| sc_engine::EngineError::Encode(e.message);
    sc_engine::rewrite_animation(source, out, &mut |_, img| {
        let (width, height) = img.dimensions();
        let mut pixels = img.into_raw();
        let report = sc_annotate::render(width, height, &mut pixels, annotations, fonts)
            .map_err(|e| sc_engine::EngineError::Encode(e.to_string()))?;
        if !report.redactions_verified {
            return Err(sc_engine::EngineError::Encode(
                "a redaction could not be verified; nothing was written".into(),
            ));
        }
        let raster = Raster {
            width,
            height,
            pixels,
        };
        let raster = match crop {
            Some(c) => crop_raster(raster, c).map_err(as_engine)?,
            None => raster,
        };
        sc_engine::RgbaImage::from_raw(raster.width, raster.height, raster.pixels)
            .ok_or_else(|| sc_engine::EngineError::Encode("frame size mismatch".into()))
    })?;
    Ok(())
}

/// True when an annotation reads the pixels under it (pixelate / erase, and a magnifier, which shows them
/// enlarged): those need a full render per frame. Every other kind only paints, so it can be rendered once and
/// blended over each frame.
fn samples_pixels(a: &Annotation) -> bool {
    matches!(a, Annotation::Magnifier { .. })
        || matches!(a, Annotation::Redaction { method, .. } if !matches!(method, sc_annotate::RedactionMethod::Solid))
}

/// Draws `annotations` on every frame of the MP4 / M4V / MOV `source` (then crops), keeping the audio. Annotations
/// that only paint are rendered once on a transparent canvas and blended over each frame; a pixelate / erase
/// redaction needs the pixels under it, so then every frame is rendered in full. `progress` gets 0..=1 and returns
/// `false` to cancel (the error is then `cancelled`).
fn export_video_impl(
    state: &AppState,
    source: &Path,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    out: &Path,
    progress: &mut dyn FnMut(f32) -> bool,
) -> Result<(), CmdError> {
    let fonts = state.fonts();
    let as_engine = |e: CmdError| sc_engine::EngineError::Encode(e.message);
    let per_frame = annotations.iter().any(samples_pixels);
    let mut overlay: Option<sc_engine::RgbaImage> = None;
    let mut cancelled = false;
    let verified = || {
        sc_engine::EngineError::Encode(
            "a redaction could not be verified; nothing was written".into(),
        )
    };
    let result = sc_engine::rewrite_video(
        source,
        out,
        &mut |_, img| {
            let (width, height) = img.dimensions();
            if per_frame {
                let mut pixels = img.into_raw();
                let report = sc_annotate::render(width, height, &mut pixels, annotations, fonts)
                    .map_err(|e| sc_engine::EngineError::Encode(e.to_string()))?;
                if !report.redactions_verified {
                    return Err(verified());
                }
                let raster = Raster {
                    width,
                    height,
                    pixels,
                };
                let raster = match crop {
                    Some(c) => crop_raster(raster, c).map_err(as_engine)?,
                    None => raster,
                };
                return sc_engine::RgbaImage::from_raw(raster.width, raster.height, raster.pixels)
                    .ok_or_else(|| sc_engine::EngineError::Encode("frame size mismatch".into()));
            }
            if overlay.is_none() {
                let mut pixels = vec![0u8; width as usize * height as usize * 4];
                let report = sc_annotate::render(width, height, &mut pixels, annotations, fonts)
                    .map_err(|e| sc_engine::EngineError::Encode(e.to_string()))?;
                if !report.redactions_verified {
                    return Err(verified());
                }
                let raster = Raster {
                    width,
                    height,
                    pixels,
                };
                let raster = match crop {
                    Some(c) => crop_raster(raster, c).map_err(as_engine)?,
                    None => raster,
                };
                overlay =
                    sc_engine::RgbaImage::from_raw(raster.width, raster.height, raster.pixels);
            }
            let overlay = overlay
                .as_ref()
                .ok_or_else(|| sc_engine::EngineError::Encode("overlay size mismatch".into()))?;
            let raster = Raster {
                width,
                height,
                pixels: img.into_raw(),
            };
            let raster = match crop {
                Some(c) => crop_raster(raster, c).map_err(as_engine)?,
                None => raster,
            };
            let mut frame =
                sc_engine::RgbaImage::from_raw(raster.width, raster.height, raster.pixels)
                    .ok_or_else(|| sc_engine::EngineError::Encode("frame size mismatch".into()))?;
            sc_engine::blend_over(&mut frame, overlay);
            Ok(frame)
        },
        &mut |fraction| {
            let keep_going = progress(fraction);
            cancelled |= !keep_going;
            keep_going
        },
    );
    match result {
        Err(_) if cancelled => Err(CmdError::new("cancelled", "saving was cancelled")),
        other => other.map_err(Into::into),
    }
}

/// Runs `job` for a video export: marks an edit as running (so Cancel works and a second one is refused) and emits
/// `edit-progress` as frames go out. Other animations run without.
fn with_video_progress(
    state: &AppState,
    window: &tauri::WebviewWindow,
    job: impl FnOnce(&mut dyn FnMut(f32) -> bool) -> Result<(), CmdError>,
) -> Result<(), CmdError> {
    let guard = EditGuard::acquire(state)?;
    let mut last = None::<Instant>;
    let mut report = |fraction: f32| {
        if guard.cancel.load(Ordering::SeqCst) {
            return false;
        }
        if fraction >= 1.0 || last.is_none_or(|t| t.elapsed() >= PROGRESS_INTERVAL) {
            last = Some(Instant::now());
            let _ = window.emit_to(
                window.label(),
                "edit-progress",
                EditProgress {
                    fraction,
                    stage: "Saving video",
                },
            );
        }
        true
    };
    job(&mut report)
}

/// Saves an annotated copy of an animation or video (every frame), same format as `source_path`. Videos report
/// `edit-progress` and honour `cancel_edit`.
#[tauri::command]
pub async fn export_animated(
    window: tauri::WebviewWindow,
    state: Shared<'_>,
    source_path: String,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    out_path: String,
) -> Result<(), CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let (source, out) = (Path::new(&source_path), Path::new(&out_path));
        if sc_engine::is_annotatable_video(source) {
            with_video_progress(&state, &window, |progress| {
                export_video_impl(&state, source, &annotations, crop.as_ref(), out, progress)
            })
        } else {
            export_animated_impl(&state, source, &annotations, crop.as_ref(), out)
        }
    })
    .await
}

/// Drag out of an annotated animation: an annotated copy in a temporary folder.
#[tauri::command]
pub async fn prepare_animated_drag(
    window: tauri::WebviewWindow,
    state: Shared<'_>,
    source_path: String,
    annotations: Vec<Annotation>,
    crop: Option<Rect>,
    file_name: String,
) -> Result<DragFile, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let name = Path::new(&file_name)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| !n.is_empty() && !n.starts_with('.'))
            .unwrap_or("animation.gif")
            .to_owned();
        let source = Path::new(&source_path);
        // the same picture dragged again: the file made last time, at once
        let key = drag_key(source, &annotations, crop.as_ref(), &name);
        if let Some(f) = key.and_then(cached_drag) {
            return Ok(f);
        }
        let dir = drag_folder()?;
        let out = dir.join(&name);
        if annotations.is_empty() && crop.is_none() {
            // nothing drawn on it: the file itself, under the name asked (a link when it can be, else a copy)
            if std::fs::hard_link(source, &out).is_err() {
                std::fs::copy(source, &out)?;
            }
        } else if sc_engine::is_annotatable_video(source) {
            with_video_progress(&state, &window, |progress| {
                export_video_impl(&state, source, &annotations, crop.as_ref(), &out, progress)
            })?;
        } else {
            export_animated_impl(&state, source, &annotations, crop.as_ref(), &out)?;
        }
        let icon = dir.join(".drag-preview.png");
        std::fs::write(&icon, include_bytes!("../icons/128x128.png"))?;
        let file = DragFile {
            path: out.to_string_lossy().into_owned(),
            icon: icon.to_string_lossy().into_owned(),
        };
        if let Some(k) = key {
            remember_drag(k, &file);
        }
        Ok(file)
    })
    .await
}

/// What an animation's drag-out file is made from: the source file (path, size, time), its annotations, crop and
/// name. `None` when the source cannot be read.
fn drag_key(
    source: &Path,
    annotations: &[Annotation],
    crop: Option<&Rect>,
    name: &str,
) -> Option<u64> {
    use std::hash::{Hash, Hasher};
    let meta = std::fs::metadata(source).ok()?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    source.hash(&mut h);
    meta.len().hash(&mut h);
    meta.modified().ok().hash(&mut h);
    serde_json::to_string(annotations).ok()?.hash(&mut h);
    serde_json::to_string(&crop).ok()?.hash(&mut h);
    name.hash(&mut h);
    Some(h.finish())
}

/// The drag-out files made for animations lately, by [`drag_key`] (a few: the last pictures dragged).
static DRAG_CACHE: Mutex<Vec<(u64, DragFile, Instant)>> = Mutex::new(Vec::new());
const DRAG_CACHE_LEN: usize = 4;

/// The file made for `key`, while it is still there and well before the drag folder's cleanup can remove it.
fn cached_drag(key: u64) -> Option<DragFile> {
    let cache = DRAG_CACHE.lock().ok()?;
    let (_, f, made) = cache.iter().find(|(k, _, _)| *k == key)?;
    (made.elapsed() < DRAG_KEEP / 2 && Path::new(&f.path).is_file()).then(|| f.clone())
}

fn remember_drag(key: u64, file: &DragFile) {
    if let Ok(mut cache) = DRAG_CACHE.lock() {
        cache.retain(|(k, _, _)| *k != key);
        cache.push((key, file.clone(), Instant::now()));
        let extra = cache.len().saturating_sub(DRAG_CACHE_LEN);
        cache.drain(..extra);
    }
}

/// Turns / mirrors a whole animation into a new file in a temporary folder (kept for the session: undo goes back to
/// the previous file). The UI then opens it like any image, its annotations mapped along.
#[tauri::command]
pub async fn transform_animation(
    path: String,
    transform: sc_engine::MediaTransform,
) -> Result<String, CmdError> {
    blocking(move || {
        let src = PathBuf::from(&path);
        let out = animation_copy_path(&src)?;
        sc_engine::save_media_transformed(&src, &out, transform)?;
        let out = dunce::canonicalize(&out).unwrap_or(out);
        Ok(out.to_string_lossy().into_owned())
    })
    .await
}

/// A fresh temporary path, with the same file name, for an edited copy of the animation `src`.
fn animation_copy_path(src: &Path) -> Result<PathBuf, CmdError> {
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let name = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("animation.gif")
        .to_owned();
    let dir = std::env::temp_dir()
        .join("SkitchCraft-animations")
        .join(format!(
            "{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join(name))
}

/// Applies an image edit (rotate by any angle, perspective...) to every frame of an animated GIF / APNG / WebP, writing
/// a temporary copy; returns its path.
fn edit_animation_impl(
    state: &AppState,
    src: &Path,
    op: &sc_edit::EditOp,
) -> Result<PathBuf, CmdError> {
    let out = animation_copy_path(src)?;
    let cancel = std::sync::atomic::AtomicBool::new(false);
    let report = |_: f32, _: &str| {};
    let progress = sc_edit::Progress {
        report: &report,
        cancel: &cancel,
    };
    let mut frame = |_: usize, img: sc_engine::RgbaImage| {
        sc_edit::apply(&img, op, state.max_pixels, &progress)
            .map(|o| o.image)
            .map_err(|e| sc_engine::EngineError::Encode(e.to_string()))
    };
    if sc_engine::is_annotatable_video(src) {
        sc_engine::rewrite_video(src, &out, &mut frame, &mut |_| true)?;
    } else {
        sc_engine::rewrite_animation(src, &out, &mut frame)?;
    }
    Ok(out)
}

#[tauri::command]
pub async fn edit_animation(
    state: Shared<'_>,
    path: String,
    op: sc_edit::EditOp,
) -> Result<String, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        edit_animation_impl(&state, Path::new(&path), &op).map(|p| {
            dunce::canonicalize(&p)
                .unwrap_or(p)
                .to_string_lossy()
                .into_owned()
        })
    })
    .await
}

/// Keeps `start .. end` (seconds) of a video, played `speed` times as fast, into a new file in a temporary folder (the
/// video saved or dragged out is made from it); returns its path.
#[tauri::command]
pub async fn trim_video(
    path: String,
    start: f64,
    end: f64,
    speed: f64,
) -> Result<String, CmdError> {
    blocking(move || {
        let src = PathBuf::from(&path);
        let out = animation_copy_path(&src)?;
        sc_engine::trim_video(&src, &out, start, end, speed)?;
        let out = dunce::canonicalize(&out).unwrap_or(out);
        Ok(out.to_string_lossy().into_owned())
    })
    .await
}

/// An animation decoded for playback: frames come from the `sc` protocol at `/frame/{id}/{index}`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimationInfo {
    pub id: u64,
    pub width: u32,
    pub height: u32,
    pub frame_width: u32,
    pub frame_height: u32,
    pub delays: Vec<u32>,
}

/// Frames bigger than this are scaled down for playback (the export always uses the full frames).
const PLAYBACK_FRAME_PIXELS: u64 = 4_000_000;
/// All frames of one animation together, for playback.
const PLAYBACK_BYTES: u64 = 384 << 20;

/// Decodes an animated GIF / APNG / WebP so the app plays it itself and knows the frame on screen (the obscure
/// previews follow it).
#[tauri::command]
pub async fn load_animation(state: Shared<'_>, path: String) -> Result<AnimationInfo, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let a =
            sc_engine::decode_animation(Path::new(&path), PLAYBACK_FRAME_PIXELS, PLAYBACK_BYTES)?;
        let (width, height, frame_width, frame_height, delays) = (
            a.width,
            a.height,
            a.frame_width,
            a.frame_height,
            a.delays_ms.clone(),
        );
        let id = state.add_animation(a);
        Ok(AnimationInfo {
            id,
            width,
            height,
            frame_width,
            frame_height,
            delays,
        })
    })
    .await
}

/// Shows `path` selected in the system file manager (Finder, Explorer), or opens its folder elsewhere.
#[tauri::command]
pub async fn reveal_in_folder(path: String) -> Result<(), CmdError> {
    blocking(move || {
        let p = PathBuf::from(&path);
        if !p.exists() {
            return Err(CmdError::from(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "the file is no longer there",
            )));
        }
        #[cfg(target_os = "macos")]
        let status = std::process::Command::new("open")
            .arg("-R")
            .arg(&p)
            .status();
        #[cfg(target_os = "windows")]
        let status = std::process::Command::new("explorer")
            .arg(format!("/select,{}", p.display()))
            .status();
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        let status = std::process::Command::new("xdg-open")
            .arg(p.parent().unwrap_or(&p))
            .status();
        status.map(|_| ()).map_err(CmdError::from)
    })
    .await
}

// ---------------------------------------------------------------- PDF documents
//
// The page pictures are rendered by the web view (pdf.js) and written here as PNG files; the engine opens them like
// any picture. Saving writes the original PDF back with the changes (crate `sc-pdf`).

/// Largest PDF the app reads.
const MAX_PDF_BYTES: u64 = 1 << 30;

/// The bytes of a PDF file, for the page renderer.
#[tauri::command]
pub async fn read_pdf(path: String) -> Result<tauri::ipc::Response, CmdError> {
    blocking(move || {
        let p = PathBuf::from(&path);
        if !p
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
        {
            return Err(CmdError::invalid("not a PDF file"));
        }
        if std::fs::metadata(&p)?.len() > MAX_PDF_BYTES {
            return Err(CmdError::invalid("this PDF is too large"));
        }
        Ok(tauri::ipc::Response::new(std::fs::read(&p)?))
    })
    .await
}

/// Folder holding the page pictures of `pdf` (one per PDF and run).
/// Folder (in the temporary folder) holding the pictures of the pages of every PDF opened.
const PDF_PAGES_ROOT: &str = "SkitchCraft-pdf";

/// True for the picture of a PDF page (a file under [`PDF_PAGES_ROOT`]): it stands for its PDF only while that PDF is
/// open, so it is never a recent file.
pub(crate) fn is_pdf_page_picture(path: &str) -> bool {
    Path::new(path)
        .components()
        .any(|c| c.as_os_str() == PDF_PAGES_ROOT)
}

fn pdf_pages_dir(pdf: &str) -> PathBuf {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    pdf.hash(&mut h);
    std::env::temp_dir().join(PDF_PAGES_ROOT).join(format!(
        "{}-{:016x}",
        std::process::id(),
        h.finish()
    ))
}

/// File name of page `index` (0-based) of `pdf`: "<name> — page 3.png" (sorts like the pages).
fn pdf_page_name(pdf: &str, index: u32) -> String {
    let stem = Path::new(pdf)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("PDF");
    let stem: String = stem
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':'))
        .collect();
    format!("{stem} p{:04}.png", index + 1)
}

fn write_pdf_page_impl(pdf: &str, index: u32, png: &[u8]) -> Result<String, CmdError> {
    if !png.starts_with(b"\x89PNG") {
        return Err(CmdError::invalid("a page picture must be a PNG"));
    }
    let dir = pdf_pages_dir(pdf);
    std::fs::create_dir_all(&dir)?;
    let out = dir.join(pdf_page_name(pdf, index));
    std::fs::write(&out, png)?;
    // canonical: the engine names files that way (see open_document)
    let out = dunce::canonicalize(&out).unwrap_or(out);
    Ok(out.to_string_lossy().into_owned())
}

/// Writes one rendered page (PNG bytes as the request body; `x-pdf` = the PDF's path, URI-encoded, `x-index` = page
/// index from 0) and returns the picture's path.
#[tauri::command]
pub async fn write_pdf_page(request: tauri::ipc::Request<'_>) -> Result<String, CmdError> {
    let header = |k: &str| {
        request
            .headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
    };
    let pdf = header("x-pdf")
        .map(|v| percent_decode(&v))
        .ok_or_else(|| CmdError::invalid("missing x-pdf"))?;
    let index: u32 = header("x-index")
        .and_then(|v| v.parse().ok())
        .ok_or_else(|| CmdError::invalid("missing x-index"))?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(CmdError::invalid(
            "the page picture must be sent as raw bytes",
        ));
    };
    let bytes = bytes.clone();
    blocking(move || write_pdf_page_impl(&pdf, index, &bytes)).await
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        // bytes, not a string slice: a '%' next to a multi-byte character must not split it
        if b[i] == b'%'
            && i + 2 < b.len()
            && let Some(v) = std::str::from_utf8(&b[i + 1..i + 3])
                .ok()
                .and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(v);
            i += 3;
            continue;
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// One page of a PDF being saved: its rendered picture, the edited picture when the page was edited (turned...),
/// and its annotations and crop.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfPageSpec {
    pub index: usize,
    pub path: String,
    pub doc_id: Option<u64>,
    pub annotations: Vec<Annotation>,
    pub crop: Option<Rect>,
    /// Lines of the page's own text that were edited: removed from the page's text and written again as real text.
    #[serde(default)]
    pub edits: Vec<PdfLineEdit>,
    /// The links of the page as they must be in the saved file; absent: leave the page's links alone.
    #[serde(default)]
    pub links: Option<Vec<PdfLinkSpec>>,
}

/// One link of a page as the UI knows it: its box in picture pixels and where it goes (an address, or a page of the
/// same document, 0-based).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfLinkSpec {
    #[serde(rename = "box")]
    pub bbox: Rect,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub page: Option<usize>,
}

/// The links to write for a page. An address that may not be opened is left out; a link with neither a usable address
/// nor a page is left out. Boxes are moved by (`dx`, `dy`) first: the origin of the picture a flattened page was cut
/// out of.
fn link_outs(specs: Option<&[PdfLinkSpec]>, dx: f64, dy: f64) -> Option<Vec<sc_pdf::LinkOut>> {
    specs.map(|list| {
        list.iter()
            .filter_map(|l| {
                let target = match (&l.url, l.page) {
                    (Some(u), _) if openable_url(u) => sc_pdf::LinkTarget::Url(u.clone()),
                    (_, Some(n)) => sc_pdf::LinkTarget::Page(n),
                    _ => return None,
                };
                let b = &l.bbox;
                Some(sc_pdf::LinkOut {
                    rect: [b.x - dx, b.y - dy, b.width, b.height],
                    target,
                })
            })
            .collect()
    })
}

/// The layer of `annotations` laid over a PDF page that keeps its text (RGBA8, the size of `page`, the page's
/// picture). A magnifier shows the page under the layer with its edited lines (`edits`) as they will be written:
/// they are drawn into `page` first, which only serves as what the layer lies over.
fn pdf_overlay(
    w: u32,
    h: u32,
    page: &mut [u8],
    annotations: &[Annotation],
    edits: &[PdfLineEdit],
    fonts: &sc_annotate::FontSet,
) -> Result<Vec<u8>, CmdError> {
    let mut pixels = vec![0u8; w as usize * h as usize * 4];
    let magnifies = annotations
        .iter()
        .any(|a| matches!(a, Annotation::Magnifier { .. }));
    if magnifies && !edits.is_empty() {
        let lines = crate::pdf_text::with_baked_edits(&[], edits);
        sc_annotate::render(w, h, page, &lines, fonts)
            .map_err(|e| CmdError::invalid(e.to_string()))?;
    }
    sc_annotate::render_over(w, h, page, &mut pixels, annotations, fonts)
        .map_err(|e| CmdError::invalid(e.to_string()))?;
    Ok(pixels)
}

fn export_pdf_impl(
    state: &AppState,
    source: &Path,
    pages: &[PdfPageSpec],
    out: &Path,
) -> Result<PdfSaveNotes, CmdError> {
    let mut edits = Vec::new();
    let mut flattened = 0;
    for p in pages {
        if p.annotations.is_empty()
            && p.crop.is_none()
            && p.doc_id.is_none()
            && p.edits.is_empty()
            && p.links.is_none()
        {
            continue; // untouched: the page stays as it is
        }
        let (mut rendered, _, _) =
            sc_engine::decode_file(Path::new(&p.path), &sc_engine::DecodeOptions::default())?;
        let render_width = rendered.width;
        // obscured areas must not leave the hidden content in the file; an edited picture no longer matches the page
        let flatten = p.doc_id.is_some()
            || p.annotations
                .iter()
                .any(|a| matches!(a, Annotation::Redaction { .. }));
        if flatten {
            // edited text lines are drawn into the picture first (the page's text is a picture from here on): under
            // everything drawn on the page, so a dim layer darkens them and a magnifier shows them
            let annotations = crate::pdf_text::with_baked_edits(&p.annotations, &p.edits);
            flattened += usize::from(!p.edits.is_empty());
            let mut raster = match p.doc_id {
                Some(id) => state.store.full_image(id)?,
                None => rendered,
            };
            let report = sc_annotate::render(
                raster.width,
                raster.height,
                &mut raster.pixels,
                &annotations,
                state.fonts(),
            )
            .map_err(|e| CmdError::invalid(e.to_string()))?;
            if !report.redactions_verified {
                return Err(CmdError::new(
                    "redaction_failed",
                    "a redaction could not be verified; nothing was written",
                ));
            }
            // the links keep their place on the picture: its cut-out corner becomes the page's corner
            let (dx, dy) = p
                .crop
                .as_ref()
                .and_then(|c| snap_crop(c, raster.width, raster.height))
                .map_or((0.0, 0.0), |(x, y, _, _)| (f64::from(x), f64::from(y)));
            let raster = match &p.crop {
                Some(c) => crop_raster(raster, c)?,
                None => raster,
            };
            let jpeg = sc_engine::encode(&raster, sc_engine::ExportFormat::Jpeg { quality: 92 })?;
            edits.push(sc_pdf::PageEdit {
                index: p.index,
                change: sc_pdf::PageChange::Replace {
                    jpeg,
                    width: raster.width,
                    height: raster.height,
                    render_width,
                },
                links: link_outs(p.links.as_deref(), dx, dy),
            });
        } else {
            let (w, h) = (rendered.width, rendered.height);
            let pixels = pdf_overlay(
                w,
                h,
                &mut rendered.pixels,
                &p.annotations,
                &p.edits,
                state.fonts(),
            )?;
            let overlay = sc_edit::RgbaImage::from_raw(w, h, pixels)
                .ok_or_else(|| CmdError::new("io", "bad overlay size"))?;
            edits.push(sc_pdf::PageEdit {
                index: p.index,
                change: sc_pdf::PageChange::Overlay {
                    overlay,
                    crop: p.crop.map(|c| [c.x, c.y, c.width, c.height]),
                    text: p.edits.iter().map(PdfLineEdit::line_edit).collect(),
                },
                links: link_outs(p.links.as_deref(), 0.0, 0.0),
            });
        }
    }
    let report = sc_pdf::write_edited(source, &edits, out).map_err(|e| match e {
        sc_pdf::PdfError::Io(io) => CmdError::from(io),
        other => CmdError::new("pdf", other.to_string()),
    })?;
    let mut notes = PdfSaveNotes::from_report(&report);
    notes.flattened_pages = flattened;
    Ok(notes)
}

/// Saves the PDF `source_path` with the pages' annotations to `out_path` (may be `source_path` itself).
#[tauri::command]
pub async fn export_pdf(
    state: Shared<'_>,
    source_path: String,
    pages: Vec<PdfPageSpec>,
    out_path: String,
) -> Result<PdfSaveNotes, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        export_pdf_impl(
            &state,
            Path::new(&source_path),
            &pages,
            Path::new(&out_path),
        )
    })
    .await
}

/// The text of a picture, recognised on device (Apple Vision): lines with their words, in pixels of the picture.
fn recognize_text_impl(
    state: &AppState,
    doc_id: u64,
) -> Result<Vec<sc_edit::vision::TextLine>, CmdError> {
    let r = state.store.full_image(doc_id)?;
    let img = sc_edit::RgbaImage::from_raw(r.width, r.height, r.pixels)
        .ok_or_else(|| CmdError::new("io", "image buffer has inconsistent size"))?;
    sc_edit::vision::recognize_text(&img).map_err(|e| CmdError::new("unavailable", e.to_string()))
}

#[tauri::command]
pub async fn recognize_text(
    state: Shared<'_>,
    doc_id: u64,
) -> Result<Vec<sc_edit::vision::TextLine>, CmdError> {
    let state = state.inner().clone();
    blocking(move || recognize_text_impl(&state, doc_id)).await
}

/// The QR codes and barcodes of a picture, read on device (the same decoder on every platform).
fn read_codes_impl(
    state: &AppState,
    doc_id: u64,
) -> Result<Vec<sc_edit::codes::CodeHit>, CmdError> {
    let r = state.store.full_image(doc_id)?;
    let img = sc_edit::RgbaImage::from_raw(r.width, r.height, r.pixels)
        .ok_or_else(|| CmdError::new("io", "image buffer has inconsistent size"))?;
    Ok(sc_edit::codes::read_codes(&img))
}

#[tauri::command]
pub async fn read_codes(
    state: Shared<'_>,
    doc_id: u64,
) -> Result<Vec<sc_edit::codes::CodeHit>, CmdError> {
    let state = state.inner().clone();
    blocking(move || read_codes_impl(&state, doc_id)).await
}

/// Whether `url` may be handed to the system: a web (http, https) or mail address with something after the
/// scheme, and no whitespace, quote or control character (so it can never pass as an option or another scheme).
fn openable_url(url: &str) -> bool {
    let rest = ["https://", "http://", "mailto:"]
        .iter()
        .find_map(|s| url.strip_prefix(s));
    rest.is_some_and(|r| !r.is_empty())
        && !url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '"')
}

/// Opens a web or mail link (https, http, mailto) in the default application.
#[tauri::command]
pub async fn open_url(url: String) -> Result<(), CmdError> {
    if !openable_url(&url) {
        return Err(CmdError::invalid("only web and mail links can be opened"));
    }
    blocking(move || {
        #[cfg(target_os = "macos")]
        let st = std::process::Command::new("open").arg(&url).status();
        #[cfg(target_os = "windows")]
        let st = std::process::Command::new("explorer").arg(&url).status();
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        let st = std::process::Command::new("xdg-open").arg(&url).status();
        st.map(|_| ()).map_err(CmdError::from)
    })
    .await
}

/// Writes the picture and the given annotations as an editable document in a temporary folder (to open a fork of
/// the history in a new window); returns its path.
#[tauri::command]
pub async fn fork_document(
    state: Shared<'_>,
    doc_id: u64,
    source_path: Option<String>,
    annotations: serde_json::Value,
    crop: Option<Rect>,
    name: String,
) -> Result<String, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let stem: String = Path::new(&name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Fork")
            .chars()
            .filter(|c| !matches!(c, '/' | '\\' | ':'))
            .collect();
        let dir = std::env::temp_dir().join("SkitchCraft-forks").join(format!(
            "{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir)?;
        let out = dir.join(format!("{stem}.skitchcraft"));
        save_document_impl(
            &state,
            doc_id,
            source_path.as_deref().map(Path::new),
            &annotations,
            crop.as_ref(),
            &out,
        )?;
        let out = dunce::canonicalize(&out).unwrap_or(out);
        Ok(out.to_string_lossy().into_owned())
    })
    .await
}

/// Drag out of a PDF: the PDF with every page's annotations, in a temporary folder.
#[tauri::command]
pub async fn prepare_pdf_drag(
    state: Shared<'_>,
    source_path: String,
    pages: Vec<PdfPageSpec>,
    file_name: String,
) -> Result<DragFile, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let name = Path::new(&file_name)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| !n.is_empty() && !n.starts_with('.'))
            .unwrap_or("document.pdf")
            .to_owned();
        let dir = drag_folder()?;
        let out = dir.join(&name);
        export_pdf_impl(&state, Path::new(&source_path), &pages, &out)?;
        let icon = dir.join(".drag-preview.png");
        std::fs::write(&icon, include_bytes!("../icons/128x128.png"))?;
        Ok(DragFile {
            path: out.to_string_lossy().into_owned(),
            icon: icon.to_string_lossy().into_owned(),
        })
    })
    .await
}
