//! Multi-file listings, file stats and change watching (PRD §4.2). Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Commands: files and windows".

use serde::Serialize;
use tauri::WebviewWindow;
use vw_folder::SortKey;

use crate::commands::{FolderListing, Shared};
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

/// Called once from `lib.rs` setup (manage the watcher state here).
pub fn setup(_app: &mut tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// A virtual listing of explicit files (multi-select open, file association with several files).
#[tauri::command]
pub async fn list_paths(
    _state: Shared<'_>,
    _paths: Vec<String>,
    _sort: Option<SortKey>,
) -> Result<FolderListing, CmdError> {
    Err(CmdError::new(
        "unavailable",
        "list_paths is not implemented yet",
    ))
}

#[tauri::command]
pub fn file_stat(path: String) -> FileStat {
    match std::fs::metadata(&path) {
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
pub fn watch_paths(_window: WebviewWindow, _paths: Vec<String>) -> Result<(), CmdError> {
    Ok(())
}
