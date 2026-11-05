//! Windows, launch paths, file-open events, single instance and the quit flow. Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Commands: files and windows".

use tauri::{AppHandle, Manager, RunEvent, Runtime, WebviewWindow};

use crate::commands::Shared;
use crate::error::CmdError;

/// Called once from `lib.rs` setup.
pub fn setup(_app: &mut tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// Single-instance plugin (registered first in `lib.rs`): forwards a second launch's paths as `open-paths`.
#[cfg(desktop)]
pub fn single_instance_plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_single_instance::init(|_app, _argv, _cwd| {})
}

/// The window that should receive app-level events (`open-paths`, `menu-command`, `capture-shortcut`):
/// the focused workspace window, else the last focused one, else `main`. Shared helper for other modules.
pub fn focused_window(app: &AppHandle) -> Option<WebviewWindow> {
    let windows = app.webview_windows();
    windows
        .values()
        .find(|w| w.is_focused().unwrap_or(false))
        .cloned()
        .or_else(|| windows.get("main").cloned())
        .or_else(|| windows.values().next().cloned())
}

/// Run-loop events (`Opened` file URLs on macOS, `ExitRequested`), called from `lib.rs`.
pub fn on_run_event(_app: &AppHandle, _event: &RunEvent) {}

/// Paths queued for the calling window (command line, `new_window`, early `Opened` events), then cleared.
#[tauri::command]
pub fn take_initial_paths(_window: WebviewWindow, state: Shared<'_>) -> Vec<String> {
    std::mem::take(
        &mut *state
            .initial_paths
            .lock()
            .unwrap_or_else(|e| e.into_inner()),
    )
}

/// Opens a new workspace window that will open `paths`; returns its label.
#[tauri::command]
pub fn new_window(_app: AppHandle, _paths: Vec<String>) -> Result<String, CmdError> {
    Err(CmdError::new(
        "unavailable",
        "new windows are not implemented yet",
    ))
}

/// The calling window's number of items with unsaved changes (drives the quit confirmation).
#[tauri::command]
pub fn set_window_dirty(_window: WebviewWindow, _count: u32) {}

/// Quits after the user confirmed discarding unsaved changes.
#[tauri::command]
pub fn confirm_quit(app: AppHandle) {
    crate::session::discard_own_recovery(&app);
    app.exit(0);
}
