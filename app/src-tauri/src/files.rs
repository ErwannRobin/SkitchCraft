//! Multi-file listings, file stats and change watching (PRD §4.2). Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Commands: files and windows".

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use vw_folder::{FolderEntry, SortKey};

use crate::commands::{FolderListing, Shared, blocking};
use crate::error::CmdError;

/// `FileStat` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub exists: bool,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: Option<u64>,
}

/// Active watchers, one set per window label.
#[derive(Default)]
pub struct WatchState(Mutex<HashMap<String, vw_folder::Watcher>>);

/// Called once from `lib.rs` setup (manage the watcher state here).
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(WatchState::default());
    Ok(())
}

/// Stops the watchers of a destroyed window.
pub fn drop_window(app: &AppHandle, label: &str) {
    if let Some(state) = app.try_state::<WatchState>() {
        state
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(label);
    }
}

/// The folder all entries share, or `""` when they come from several folders.
fn common_parent(entries: &[FolderEntry]) -> String {
    let mut parents = entries
        .iter()
        .map(|e| std::path::Path::new(&e.path).parent());
    let Some(Some(first)) = parents.next() else {
        return String::new();
    };
    if parents.all(|p| p == Some(first)) {
        first.to_string_lossy().into_owned()
    } else {
        String::new()
    }
}

/// A virtual listing of explicit files (multi-select open, file association with several files).
#[tauri::command]
pub async fn list_paths(
    state: Shared<'_>,
    paths: Vec<String>,
    sort: Option<SortKey>,
) -> Result<FolderListing, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let entries = vw_folder::entries_for_paths(&paths, sort);
        if entries.is_empty() {
            return Err(CmdError::invalid("none of the paths is a supported image"));
        }
        Ok(FolderListing {
            listing_id: state.add_listing(entries.clone()),
            folder: common_parent(&entries),
            entries,
            selected_index: Some(0),
        })
    })
    .await
}

#[tauri::command]
pub async fn file_stat(path: String) -> Result<FileStat, CmdError> {
    blocking(move || Ok(stat(&path))).await
}

fn stat(path: &str) -> FileStat {
    match std::fs::metadata(path) {
        Ok(m) => FileStat {
            exists: true,
            is_dir: m.is_dir(),
            size: m.len(),
            modified_ms: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64),
        },
        Err(_) => FileStat {
            exists: false,
            is_dir: false,
            size: 0,
            modified_ms: None,
        },
    }
}

/// Replaces the set of paths watched for the calling window; changes arrive as `fs-change` events.
#[tauri::command]
pub async fn watch_paths(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, WatchState>,
    paths: Vec<String>,
) -> Result<(), CmdError> {
    let label = window.label().to_string();
    if paths.is_empty() {
        state
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&label);
        return Ok(());
    }
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let target = label.clone();
    let watcher = vw_folder::Watcher::new(&paths, move |change| {
        let _ = app.emit_to(target.as_str(), "fs-change", change);
    })?;
    // Replacing drops (stops) the previous watcher of this window.
    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(label, watcher);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str) -> FolderEntry {
        FolderEntry {
            path: path.into(),
            name: String::new(),
            size: 0,
            modified_ms: 0,
            width: None,
            height: None,
        }
    }

    #[test]
    fn common_parent_is_shared_folder_or_empty() {
        let same = [entry("/a/x.png"), entry("/a/y.png")];
        assert_eq!(common_parent(&same), "/a");
        let mixed = [entry("/a/x.png"), entry("/b/y.png")];
        assert_eq!(common_parent(&mixed), "");
        assert_eq!(common_parent(&[]), "");
    }

    #[test]
    fn file_stat_reports_missing_and_present() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.png");
        std::fs::write(&f, b"abc").unwrap();
        let s = stat(&f.to_string_lossy());
        assert!(s.exists && !s.is_dir && s.size == 3 && s.modified_ms.is_some());
        let m = stat(&dir.path().join("no").to_string_lossy());
        assert!(!m.exists);
    }
}
