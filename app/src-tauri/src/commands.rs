//! Tauri commands (contract: docs/phase0/prototype-architecture.md).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use serde::Serialize;
use tauri::State;
use vw_annotate::{Annotation, Rect};
use vw_engine::{ImageSummary, Raster};
use vw_folder::{FolderEntry, SortKey};

use crate::error::CmdError;
use crate::state::{AppState, EngineStats};

type Shared<'a> = State<'a, Arc<AppState>>;

async fn blocking<T, F>(f: F) -> Result<T, CmdError>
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
    let img = state
        .store
        .get(doc_id)
        .ok_or_else(|| CmdError::new("not_found", "image is not open"))?;
    let base = img
        .pyramid
        .level(0)
        .ok_or_else(|| CmdError::new("io", "image has no level 0"))?;

    let t = Instant::now();
    let mut raster = Raster {
        width: base.width,
        height: base.height,
        pixels: base.pixels.clone(),
    };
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

fn export_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    out_path: &str,
    crop: Option<&Rect>,
) -> Result<ExportReport, CmdError> {
    let out = Path::new(out_path);
    let format = vw_engine::export_format_for_path(out).ok_or_else(|| {
        CmdError::invalid("unsupported export extension (use .png, .jpg or .jpeg)")
    })?;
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
) -> Result<ExportReport, CmdError> {
    let state = state.inner().clone();
    blocking(move || export_impl(&state, doc_id, &annotations, &out_path, crop.as_ref())).await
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

/// Returns the paths passed on the command line at launch, then clears them.
#[tauri::command]
pub fn take_initial_paths(state: Shared<'_>) -> Vec<String> {
    std::mem::take(
        &mut *state
            .initial_paths
            .lock()
            .unwrap_or_else(|e| e.into_inner()),
    )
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
        let rep = export_impl(&state, id, &[redaction()], out.to_str().unwrap(), None).unwrap();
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
            dir.path().join("o.bmp").to_str().unwrap(),
            None,
        );
        assert_eq!(bad.unwrap_err().code, "invalid");
        let missing = export_impl(
            &state,
            999,
            &[],
            dir.path().join("o.png").to_str().unwrap(),
            None,
        );
        assert_eq!(missing.unwrap_err().code, "not_found");
        assert!(!dir.path().join("o.png").exists());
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
}
