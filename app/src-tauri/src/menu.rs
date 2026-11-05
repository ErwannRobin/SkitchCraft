//! Native application menu (macOS only; PRD §6.5). Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Native menu". Items emit `menu-command { id }` to the focused window.

use tauri::AppHandle;

/// Called once from `lib.rs` setup: builds and installs the menu on macOS (no menu bar elsewhere).
pub fn setup(_app: &mut tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// Rebuilds File ▸ Open Recent from `paths` (newest first). No-op outside macOS.
pub fn set_recents(_app: &AppHandle, _paths: &[String]) {}
