//! Recent files, preferences and crash recovery (PRD §9.6, §10). Owner: session agent.
//! Contract: `docs/p0-completion.md`, sections "vw-db" and "Commands: session".

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, WebviewWindow};
use vw_engine::ImageSummary;

use crate::commands::Shared;
use crate::error::CmdError;

/// `RecentFile` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    pub path: String,
    pub file_name: String,
    pub last_opened_ms: u64,
    pub file_type: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub exists: bool,
}

/// `RecoveryItem` in the contract (UI → Rust). `annotations` and `crop` are stored verbatim.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryItem {
    pub key: String,
    pub source_path: Option<String>,
    pub file_name: String,
    pub annotations: Value,
    pub crop: Value,
    pub image_doc_id: Option<u64>,
    pub source_modified_ms: Option<u64>,
    pub source_size: Option<u64>,
}

/// One item of `RecoverySession` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryItemInfo {
    pub key: String,
    pub source_path: Option<String>,
    pub file_name: String,
    pub annotation_count: usize,
    pub edited: bool,
    pub source_missing: bool,
    pub source_changed: bool,
}

/// `RecoverySession` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverySession {
    pub id: String,
    pub created_ms: u64,
    pub updated_ms: u64,
    pub items: Vec<RecoveryItemInfo>,
}

/// `RecoveredItem` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredItem {
    pub key: String,
    pub source_path: Option<String>,
    pub file_name: String,
    pub annotations: Value,
    pub crop: Value,
    pub image: Option<ImageSummary>,
    pub source_changed: bool,
}

/// Called once from `lib.rs` setup: opens the database (app data dir) and manages the session state.
pub fn setup(_app: &mut tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// A preference value for other modules (shortcuts at startup). `None` when unset or the DB is unavailable.
pub fn pref_value(_app: &AppHandle, _key: &str) -> Option<Value> {
    None
}

/// Stores a preference for other modules; errors are logged, not returned.
pub fn set_pref_value(_app: &AppHandle, _key: &str, _value: Value) {}

/// Deletes every recovery session owned by this process (the user chose to quit and discard).
pub fn discard_own_recovery(_app: &AppHandle) {}

fn unavailable() -> CmdError {
    CmdError::new("unavailable", "session storage is not implemented yet")
}

#[tauri::command]
pub fn recent_list(_limit: Option<u32>) -> Result<Vec<RecentFile>, CmdError> {
    Ok(Vec::new())
}

#[tauri::command]
pub fn recent_add(
    app: AppHandle,
    path: String,
    _file_type: Option<String>,
    _width: Option<u32>,
    _height: Option<u32>,
) -> Result<(), CmdError> {
    // After the insert: refresh File ▸ Open Recent and tell every window (`recents-changed`).
    crate::menu::set_recents(&app, &[path]);
    Ok(())
}

#[tauri::command]
pub fn recent_clear(_app: AppHandle) -> Result<(), CmdError> {
    Ok(())
}

#[tauri::command]
pub fn pref_get(_key: String) -> Result<Option<Value>, CmdError> {
    Ok(None)
}

#[tauri::command]
pub fn pref_set(_key: String, _value: Value) -> Result<(), CmdError> {
    Err(unavailable())
}

#[tauri::command]
pub fn recovery_begin(_window: WebviewWindow) -> Result<String, CmdError> {
    Err(unavailable())
}

#[tauri::command]
pub async fn recovery_save(
    _state: Shared<'_>,
    _session_id: String,
    _items: Vec<RecoveryItem>,
) -> Result<(), CmdError> {
    Err(unavailable())
}

#[tauri::command]
pub fn recovery_list() -> Result<Vec<RecoverySession>, CmdError> {
    Ok(Vec::new())
}

#[tauri::command]
pub async fn recovery_restore(
    _state: Shared<'_>,
    _session_id: String,
) -> Result<Vec<RecoveredItem>, CmdError> {
    Err(unavailable())
}

#[tauri::command]
pub fn recovery_discard(_session_id: String) -> Result<(), CmdError> {
    Ok(())
}
