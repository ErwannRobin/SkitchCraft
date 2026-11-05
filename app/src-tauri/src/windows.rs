//! Windows, launch paths, file-open events, single instance and the quit flow. Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Commands: files and windows".

use tauri::{AppHandle, RunEvent, Runtime, WebviewWindow};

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
