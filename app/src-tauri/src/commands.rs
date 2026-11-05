//! Tauri commands (contract: docs/phase0/prototype-architecture.md).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use serde::Serialize;
use tauri::State;
use vw_annotate::Annotation;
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

fn export_impl(
    state: &AppState,
    doc_id: u64,
    annotations: &[Annotation],
    out_path: &str,
) -> Result<ExportReport, CmdError> {
    let out = Path::new(out_path);
    let format = vw_engine::export_format_for_path(out).ok_or_else(|| {
        CmdError::invalid("unsupported export extension (use .png, .jpg or .jpeg)")
    })?;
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
        redactions_verified: report.redactions_verified,
        warnings: report.warnings,
    })
}

#[tauri::command]
pub async fn export_flattened(
    state: Shared<'_>,
    doc_id: u64,
    annotations: Vec<Annotation>,
    out_path: String,
) -> Result<ExportReport, CmdError> {
    let state = state.inner().clone();
    blocking(move || export_impl(&state, doc_id, &annotations, &out_path)).await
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
    use vw_annotate::{Rect, RedactionMethod};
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
        let rep = export_impl(&state, id, &[redaction()], out.to_str().unwrap()).unwrap();
        assert!(rep.redactions_verified);
        assert_eq!((rep.width, rep.height), (64, 64));
        assert!(!dir.path().join("out.png.vw-tmp").exists());
        let (r, _, _) = vw_engine::decode_file(&out, &Default::default()).unwrap();
        let px = |x: usize, y: usize| r.pixels[(y * 64 + x) * 4..][..4].to_vec();
        assert_eq!(px(10, 10), vec![0, 0, 0, 255]);
        assert_eq!(px(40, 40), vec![200, 100, 50, 255]);
    }

    #[test]
    fn export_errors() {
        let (dir, state, id) = setup();
        let bad = export_impl(&state, id, &[], dir.path().join("o.bmp").to_str().unwrap());
        assert_eq!(bad.unwrap_err().code, "invalid");
        let missing = export_impl(&state, 999, &[], dir.path().join("o.png").to_str().unwrap());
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
