//! Global capture shortcuts (PRD §4.3, §6.5). Owner: capture agent.
//! Contract: `docs/p0-completion.md`, section "Commands: capture".

use std::str::FromStr;
use std::sync::Mutex;

use sc_capture::CaptureMode;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState as KeyState};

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

const PREF_KEY: &str = "capture.shortcuts";

/// Current shortcuts and registration errors.
#[derive(Default)]
pub struct ShortcutRuntime(Mutex<ShortcutState>);

impl ShortcutRuntime {
    fn get(&self) -> ShortcutState {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn set(&self, state: ShortcutState) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = state;
    }
}

#[derive(Serialize, Clone)]
struct ShortcutPayload {
    mode: CaptureMode,
}

/// Platform defaults (contract: screen and region only).
fn default_shortcuts() -> CaptureShortcuts {
    if cfg!(windows) {
        CaptureShortcuts {
            region: Some("Shift+PrintScreen".into()),
            window: None,
            screen: Some("Ctrl+PrintScreen".into()),
        }
    } else {
        CaptureShortcuts {
            region: Some("CommandOrControl+Shift+2".into()),
            window: None,
            screen: Some("CommandOrControl+Shift+1".into()),
        }
    }
}

/// Saved shortcuts, or the defaults when nothing valid is saved.
fn load_shortcuts(app: &AppHandle) -> CaptureShortcuts {
    crate::session::pref_value(app, PREF_KEY)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_else(default_shortcuts)
}

fn clean(v: &Option<String>) -> Option<&str> {
    v.as_deref().map(str::trim).filter(|a| !a.is_empty())
}

fn entries(s: &CaptureShortcuts) -> [(CaptureMode, Option<&str>); 3] {
    [
        (CaptureMode::Region, clean(&s.region)),
        (CaptureMode::Window, clean(&s.window)),
        (CaptureMode::Screen, clean(&s.screen)),
    ]
}

/// The mode whose accelerator is the pressed shortcut (modes that failed to register are skipped).
fn mode_for(state: &ShortcutState, pressed: &Shortcut) -> Option<CaptureMode> {
    entries(&state.shortcuts)
        .into_iter()
        .filter(|(mode, _)| !state.errors.iter().any(|e| e.mode == *mode))
        .find_map(|(mode, acc)| {
            let parsed = Shortcut::from_str(acc?).ok()?;
            (parsed.id() == pressed.id()).then_some(mode)
        })
}

/// Unregisters everything and registers `wanted`; returns what is active plus the failures.
fn apply(app: &AppHandle, wanted: CaptureShortcuts) -> ShortcutState {
    let gs = app.global_shortcut();
    let mut errors = Vec::new();
    if let Err(e) = gs.unregister_all() {
        log::warn!("global shortcuts: unregister_all failed: {e}");
    }
    for (mode, acc) in entries(&wanted) {
        let Some(acc) = acc else { continue };
        let result = Shortcut::from_str(acc)
            .map_err(|e| e.to_string())
            .and_then(|sc| gs.register(sc).map_err(|e| e.to_string()));
        if let Err(message) = result {
            errors.push(ShortcutError {
                mode,
                accelerator: acc.to_owned(),
                message,
            });
        }
    }
    ShortcutState {
        shortcuts: wanted,
        errors,
    }
}

/// Stops a running screen recording; otherwise brings the window to the front if it is hidden or minimized, then
/// tells it to start a capture.
fn on_shortcut(app: &AppHandle, mode: CaptureMode) {
    // during a screen recording any capture shortcut stops it
    if crate::record::stop_if_recording(app) {
        return;
    }
    let Some(window) = crate::windows::focused_window(app) else {
        return;
    };
    let hidden = !window.is_visible().unwrap_or(true);
    let minimized = window.is_minimized().unwrap_or(false);
    if hidden || minimized {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit_to(window.label(), "capture-shortcut", ShortcutPayload { mode });
}

/// Called once from `lib.rs` setup: installs the global-shortcut plugin and registers the saved shortcuts.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(ShortcutRuntime::default());
    app.handle().plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, shortcut, event| {
                if event.state != KeyState::Pressed {
                    return;
                }
                let mode = app
                    .try_state::<ShortcutRuntime>()
                    .and_then(|rt| mode_for(&rt.get(), shortcut));
                if let Some(mode) = mode {
                    on_shortcut(app, mode);
                }
            })
            .build(),
    )?;
    let handle = app.handle().clone();
    let state = apply(&handle, load_shortcuts(&handle));
    for e in &state.errors {
        log::warn!(
            "capture shortcut {:?} ({}) not registered: {}",
            e.mode,
            e.accelerator,
            e.message
        );
    }
    handle.state::<ShortcutRuntime>().set(state);
    Ok(())
}

#[tauri::command]
pub fn capture_shortcuts(runtime: tauri::State<'_, ShortcutRuntime>) -> ShortcutState {
    runtime.get()
}

/// Replaces all capture shortcuts. Registration failures are reported in `errors`, not as an `Err`.
#[tauri::command]
pub fn set_capture_shortcuts(
    app: AppHandle,
    runtime: tauri::State<'_, ShortcutRuntime>,
    shortcuts: CaptureShortcuts,
) -> Result<ShortcutState, CmdError> {
    let value = serde_json::to_value(&shortcuts).map_err(|e| CmdError::invalid(e.to_string()))?;
    let state = apply(&app, shortcuts);
    crate::session::set_pref_value(&app, PREF_KEY, value);
    runtime.set(state.clone());
    Ok(state)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(s: CaptureShortcuts, errors: Vec<ShortcutError>) -> ShortcutState {
        ShortcutState {
            shortcuts: s,
            errors,
        }
    }

    #[test]
    fn defaults_parse() {
        let d = default_shortcuts();
        for (_, acc) in entries(&d) {
            if let Some(acc) = acc {
                assert!(Shortcut::from_str(acc).is_ok(), "{acc}");
            }
        }
        assert!(Shortcut::from_str("Ctrl+PrintScreen").is_ok());
        assert!(Shortcut::from_str("Shift+PrintScreen").is_ok());
    }

    #[test]
    fn finds_mode_by_shortcut() {
        let s = CaptureShortcuts {
            region: Some("CommandOrControl+Shift+2".into()),
            window: Some(" ".into()),
            screen: Some("CommandOrControl+Shift+1".into()),
        };
        let st = state(s, vec![]);
        let pressed = Shortcut::from_str("CommandOrControl+Shift+1").unwrap();
        assert_eq!(mode_for(&st, &pressed), Some(CaptureMode::Screen));
        let other = Shortcut::from_str("CommandOrControl+Shift+9").unwrap();
        assert_eq!(mode_for(&st, &other), None);
    }

    #[test]
    fn failed_modes_are_skipped() {
        let s = CaptureShortcuts {
            region: Some("Alt+R".into()),
            ..Default::default()
        };
        let err = ShortcutError {
            mode: CaptureMode::Region,
            accelerator: "Alt+R".into(),
            message: "taken".into(),
        };
        let pressed = Shortcut::from_str("Alt+R").unwrap();
        assert_eq!(mode_for(&state(s, vec![err]), &pressed), None);
    }

    #[test]
    fn saved_json_roundtrip() {
        let v = serde_json::json!({"region": "Alt+R", "window": null, "screen": null});
        let s: CaptureShortcuts = serde_json::from_value(v).unwrap();
        assert_eq!(s.region.as_deref(), Some("Alt+R"));
    }
}
