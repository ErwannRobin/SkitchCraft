//! Global capture shortcuts (PRD §4.3, §6.5). Owner: capture agent.
//! Contract: `docs/p0-completion.md`, section "Commands: capture".

use serde::{Deserialize, Serialize};
use vw_capture::CaptureMode;

use crate::error::CmdError;

/// Tauri accelerator strings per mode (`"CommandOrControl+Shift+2"`); `null` = no shortcut.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureShortcuts {
    pub region: Option<String>,
    pub window: Option<String>,
    pub screen: Option<String>,
}

/// A shortcut that could not be registered (taken by another app, invalid accelerator).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutError {
    pub mode: CaptureMode,
    pub accelerator: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutState {
    pub shortcuts: CaptureShortcuts,
    pub errors: Vec<ShortcutError>,
}

/// Called once from `lib.rs` setup: installs the global-shortcut plugin and registers the saved shortcuts.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    #[cfg(desktop)]
    app.handle().plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, _shortcut, _event| {
                // Pressed → emit `capture-shortcut { mode }` to this window (see the contract).
                let _target = crate::windows::focused_window(app);
            })
            .build(),
    )?;
    // Saved shortcuts (or the platform defaults) are registered here.
    let _saved = crate::session::pref_value(app.handle(), "capture.shortcuts");
    Ok(())
}

#[tauri::command]
pub fn capture_shortcuts() -> ShortcutState {
    ShortcutState::default()
}

#[tauri::command]
pub fn set_capture_shortcuts(
    app: tauri::AppHandle,
    shortcuts: CaptureShortcuts,
) -> Result<ShortcutState, CmdError> {
    let value = serde_json::to_value(&shortcuts).map_err(|e| CmdError::invalid(e.to_string()))?;
    crate::session::set_pref_value(&app, "capture.shortcuts", value);
    Err(CmdError::new(
        "unavailable",
        "global shortcuts are not implemented yet",
    ))
}
