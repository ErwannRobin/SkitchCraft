//! Tauri commands (contract: docs/phase0/prototype-architecture.md).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};
use vw_annotate::{Annotation, Rect};
use vw_engine::{ExportFormat, ImageSummary, Raster};
use vw_folder::{FolderEntry, SortKey};

use crate::error::CmdError;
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
        let entries = vw_folder::scan(&p, sort)?;
        (p, entries, None)
    } else {
        let (entries, idx) = vw_folder::siblings(&p, sort)?;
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

struct Rendered {
    raster: Raster,
    render_ms: f64,
    warnings: Vec<String>,
}

/// Render, verify redactions, then crop. Shared by export and copy.
fn render_pipeline(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    crop: Option<&Rect>,
) -> Result<Rendered, CmdError> {
    let mut raster = state.store.full_image(doc_id)?;
    let t = Instant::now();
    let report = vw_annotate::render(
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
}

impl ExportKind {
    fn extensions(self) -> &'static [&'static str] {
        match self {
            Self::Png => &["png"],
            Self::Jpeg => &["jpg", "jpeg"],
            Self::Webp => &["webp"],
            Self::Tiff => &["tif", "tiff"],
            Self::Bmp => &["bmp"],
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
}

const DEFAULT_QUALITY: u8 = 90;

/// Picks the encoder: from `options` when given (the extension must belong to the format), else from the extension.
fn resolve_format(out: &Path, options: Option<&ExportOptions>) -> Result<ExportFormat, CmdError> {
    let Some(o) = options else {
        return vw_engine::export_format_for_path(out).ok_or_else(|| {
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
    let quality = o.quality.unwrap_or(DEFAULT_QUALITY);
    if !(1..=100).contains(&quality) {
        return Err(CmdError::invalid("quality must be between 1 and 100"));
    }
    Ok(match o.format {
        ExportKind::Png => ExportFormat::Png,
        ExportKind::Jpeg => ExportFormat::Jpeg { quality },
        ExportKind::Webp if o.lossless == Some(true) => ExportFormat::Webp { quality: None },
        ExportKind::Webp => ExportFormat::Webp {
            quality: Some(quality),
        },
        ExportKind::Tiff => ExportFormat::Tiff,
        ExportKind::Bmp => ExportFormat::Bmp,
    })
}

fn export_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    out_path: &str,
    crop: Option<&Rect>,
    options: Option<&ExportOptions>,
) -> Result<ExportReport, CmdError> {
    let out = Path::new(out_path);
    let format = resolve_format(out, options)?;
    let Rendered {
        raster,
        render_ms,
        warnings,
    } = render_pipeline(state, doc_id, annotations, crop)?;

    let t = Instant::now();
    let bytes = vw_engine::encode(&raster, format)?;
    let encode_ms = t.elapsed().as_secs_f64() * 1e3;

    let mut tmp = out.as_os_str().to_owned();
    tmp.push(".vw-tmp");
    let tmp = PathBuf::from(tmp);
    let written = std::fs::write(&tmp, &bytes).and_then(|()| std::fs::rename(&tmp, out));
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
) -> Result<(Raster, CopyReport), CmdError> {
    let r = render_pipeline(state, doc_id, annotations, crop)?;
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
) -> Result<CopyReport, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let (raster, report) = copy_impl(&state, doc_id, &annotations, crop.as_ref())?;
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| CmdError::new("io", format!("clipboard unavailable: {e}")))?;
        clipboard
            .set_image(arboard::ImageData {
                width: raster.width as usize,
                height: raster.height as usize,
                bytes: std::borrow::Cow::Owned(raster.pixels),
            })
            .map_err(|e| CmdError::new("io", format!("could not write to clipboard: {e}")))?;
        Ok(report)
    })
    .await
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

fn to_rgba(raster: Raster) -> Result<vw_edit::RgbaImage, CmdError> {
    vw_edit::RgbaImage::from_raw(raster.width, raster.height, raster.pixels)
        .ok_or_else(|| CmdError::new("io", "image buffer has inconsistent size"))
}

fn edit_impl(
    state: &AppState,
    window: &tauri::WebviewWindow,
    doc_id: u64,
    op: &vw_edit::EditOp,
) -> Result<EditResult, CmdError> {
    let _guard = EditGuard::acquire(state)?;
    let source = state
        .store
        .get(doc_id)
        .ok_or_else(|| CmdError::new("not_found", "image is not open"))?;
    let display_name = source.summary(true).file_name;
    let input = to_rgba(state.store.full_image(doc_id)?)?;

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
    let progress = vw_edit::Progress {
        report: &report,
        cancel: &_guard.cancel,
    };
    let out = vw_edit::apply(&input, op, state.max_pixels, &progress)?;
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
}

#[tauri::command]
pub async fn edit_image(
    window: tauri::WebviewWindow,
    state: Shared<'_>,
    doc_id: u64,
    op: vw_edit::EditOp,
) -> Result<EditResult, CmdError> {
    let state = state.inner().clone();
    blocking(move || edit_impl(&state, &window, doc_id, &op)).await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentQuad {
    pub quad: Option<vw_edit::Quad>,
    pub confidence: f32,
}

#[tauri::command]
pub async fn detect_document(state: Shared<'_>, doc_id: u64) -> Result<DocumentQuad, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let img = to_rgba(state.store.full_image(doc_id)?)?;
        Ok(match vw_edit::detect_document(&img) {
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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditCapabilities {
    pub remove_background: Vec<vw_edit::RemoveBackgroundMethod>,
    pub max_pixels: u64,
}

#[tauri::command]
pub fn edit_capabilities(state: Shared<'_>) -> EditCapabilities {
    EditCapabilities {
        remove_background: vw_edit::background_methods(),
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
    use vw_annotate::RedactionMethod;
    use vw_engine::ExportFormat;

    fn setup() -> (tempfile::TempDir, AppState, u64) {
        let dir = tempfile::tempdir().unwrap();
        let pixels = [200u8, 100, 50, 255].repeat(64 * 64);
        let bytes = vw_engine::encode(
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
        )
        .unwrap();
        assert!(rep.redactions_verified);
        assert_eq!((rep.width, rep.height), (64, 64));
        assert!(!dir.path().join("out.png.vw-tmp").exists());
        let (r, _, _) = vw_engine::decode_file(&out, &Default::default()).unwrap();
        let px = |x: usize, y: usize| r.pixels[(y * 64 + x) * 4..][..4].to_vec();
        assert_eq!(px(10, 10), vec![0, 0, 0, 255]);
        assert_eq!(px(40, 40), vec![200, 100, 50, 255]);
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
    fn pipeline_crops_after_redaction() {
        let (_dir, state, id) = setup();
        let (r, rep) =
            copy_impl(&state, id, &[redaction()], Some(&rc(4.0, 4.0, 10.0, 10.0))).unwrap();
        assert_eq!((r.width, r.height), (10, 10));
        assert_eq!((rep.width, rep.height), (10, 10));
        assert!(rep.redactions_verified);
        let px = |x: usize, y: usize| r.pixels[(y * 10 + x) * 4..][..4].to_vec();
        assert_eq!(px(6, 6), vec![0, 0, 0, 255]); // redaction starts at (8,8) -> local (4,4)
        assert_eq!(px(0, 0), vec![200, 100, 50, 255]);
        let err = copy_impl(&state, id, &[], Some(&rc(100.0, 100.0, 5.0, 5.0))).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = copy_impl(&state, 999, &[], None).unwrap_err();
        assert_eq!(err.code, "not_found");
        // unverifiable solid redaction is refused
        let bad = Annotation::Redaction {
            id: "r".into(),
            bounds: rc(f64::NAN, 0.0, 1.0, 1.0),
            method: RedactionMethod::Solid,
        };
        assert_eq!(
            copy_impl(&state, id, &[bad], None).unwrap_err().code,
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
        );
        assert_eq!(bad.unwrap_err().code, "invalid");
        let missing = export_impl(
            &state,
            999,
            &[],
            dir.path().join("o.png").to_str().unwrap(),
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
            let rep = export_impl(&state, id, &[], out.to_str().unwrap(), None, Some(&o)).unwrap();
            assert_eq!((rep.width, rep.height), (64, 64), "{name}");
            assert!(out.exists() && !dir.path().join(format!("{name}.vw-tmp")).exists());
            let (r, _, _) = vw_engine::decode_file(&out, &Default::default()).unwrap();
            assert_eq!((r.width, r.height), (64, 64), "{name}");
        }
        // A mismatched extension writes nothing.
        let out = dir.path().join("bad.png");
        let o = opts(ExportKind::Webp, None, None);
        let err = export_impl(&state, id, &[], out.to_str().unwrap(), None, Some(&o)).unwrap_err();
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
}
