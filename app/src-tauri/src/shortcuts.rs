//! Global capture shortcuts (PRD §4.3, §6.5). Owner: capture agent.
//! Contract: `docs/p0-completion.md`, section "Commands: capture". The record shortcuts start a screen recording
//! from any app, a full-screen one too, without bringing this app's window forward (docs/video-capture.md).

use std::str::FromStr;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use sc_capture::CaptureMode;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState as KeyState};

use crate::error::CmdError;

/// Tauri accelerator strings per mode (`"CommandOrControl+Shift+2"`); `null` = no shortcut. `record*`: start a
/// screen recording of that kind. A saved set without the `record*` keys (older versions) gets their defaults.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureShortcuts {
    pub region: Option<String>,
    pub window: Option<String>,
    pub screen: Option<String>,
    #[serde(default = "default_record_region")]
    pub record_region: Option<String>,
    #[serde(default)]
    pub record_window: Option<String>,
    #[serde(default = "default_record_screen")]
    pub record_screen: Option<String>,
}

/// Which shortcut: a capture (picture) or a recording (video) of a mode. JSON: the [`CaptureShortcuts`] key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ShortcutKey {
    Region,
    Window,
    Screen,
    RecordRegion,
    RecordWindow,
    RecordScreen,
}

impl ShortcutKey {
    /// The mode, and true for a recording.
    fn action(self) -> (CaptureMode, bool) {
        match self {
            ShortcutKey::Region => (CaptureMode::Region, false),
            ShortcutKey::Window => (CaptureMode::Window, false),
            ShortcutKey::Screen => (CaptureMode::Screen, false),
            ShortcutKey::RecordRegion => (CaptureMode::Region, true),
            ShortcutKey::RecordWindow => (CaptureMode::Window, true),
            ShortcutKey::RecordScreen => (CaptureMode::Screen, true),
        }
    }
}

/// A shortcut that could not be registered (taken by another app, invalid accelerator).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutError {
    pub key: ShortcutKey,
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

/// While a screen recording runs: switches the live drawing between drawing and using the apps, from any app
/// (the bar's D only works while the bar or the drawing overlay has the keyboard). Same family as the record shortcuts.
pub const STUDIO_DRAW_SHORTCUT: &str = "CommandOrControl+Alt+Shift+D";
/// The studio shortcut is wanted (a recording studio is open): `apply` registers it again after its `unregister_all`.
static STUDIO_ON: AtomicBool = AtomicBool::new(false);

/// Registers (`on`) or unregisters the studio shortcut ([`STUDIO_DRAW_SHORTCUT`]).
pub fn set_studio_shortcut(app: &AppHandle, on: bool) {
    STUDIO_ON.store(on, Ordering::SeqCst);
    let Ok(sc) = Shortcut::from_str(STUDIO_DRAW_SHORTCUT) else {
        return;
    };
    let gs = app.global_shortcut();
    let result = if on {
        gs.register(sc)
    } else {
        gs.unregister(sc)
    };
    if let Err(e) = result {
        log::warn!("studio shortcut ({STUDIO_DRAW_SHORTCUT}) on={on}: {e}");
    }
}

fn is_studio_shortcut(pressed: &Shortcut) -> bool {
    Shortcut::from_str(STUDIO_DRAW_SHORTCUT).is_ok_and(|sc| sc.id() == pressed.id())
}

/// Default "record region": the capture shortcut with Alt (Option) added.
fn default_record_region() -> Option<String> {
    Some(if cfg!(windows) {
        "Alt+Shift+PrintScreen".into()
    } else {
        "CommandOrControl+Alt+Shift+2".into()
    })
}

/// Default "record screen": the capture shortcut with Alt (Option) added.
fn default_record_screen() -> Option<String> {
    Some(if cfg!(windows) {
        "Ctrl+Alt+PrintScreen".into()
    } else {
        "CommandOrControl+Alt+Shift+1".into()
    })
}

/// Platform defaults (contract: screen and region only).
fn default_shortcuts() -> CaptureShortcuts {
    let (region, screen) = if cfg!(windows) {
        ("Shift+PrintScreen", "Ctrl+PrintScreen")
    } else {
        ("CommandOrControl+Shift+2", "CommandOrControl+Shift+1")
    };
    CaptureShortcuts {
        region: Some(region.into()),
        window: None,
        screen: Some(screen.into()),
        record_region: default_record_region(),
        record_window: None,
        record_screen: default_record_screen(),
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

fn entries(s: &CaptureShortcuts) -> [(ShortcutKey, Option<&str>); 6] {
    [
        (ShortcutKey::Region, clean(&s.region)),
        (ShortcutKey::Window, clean(&s.window)),
        (ShortcutKey::Screen, clean(&s.screen)),
        (ShortcutKey::RecordRegion, clean(&s.record_region)),
        (ShortcutKey::RecordWindow, clean(&s.record_window)),
        (ShortcutKey::RecordScreen, clean(&s.record_screen)),
    ]
}

/// The shortcut whose accelerator was pressed (those that failed to register are skipped).
fn key_for(state: &ShortcutState, pressed: &Shortcut) -> Option<ShortcutKey> {
    entries(&state.shortcuts)
        .into_iter()
        .filter(|(key, _)| !state.errors.iter().any(|e| e.key == *key))
        .find_map(|(key, acc)| {
            let parsed = Shortcut::from_str(acc?).ok()?;
            (parsed.id() == pressed.id()).then_some(key)
        })
}

/// The accelerators that work now, by shortcut (for the menu icon's items).
pub fn current(app: &AppHandle) -> std::collections::HashMap<ShortcutKey, String> {
    let Some(rt) = app.try_state::<ShortcutRuntime>() else {
        return Default::default();
    };
    let state = rt.get();
    entries(&state.shortcuts)
        .into_iter()
        .filter(|(key, _)| !state.errors.iter().any(|e| e.key == *key))
        .filter_map(|(key, acc)| Some((key, acc?.to_owned())))
        .collect()
}

/// Unregisters everything and registers `wanted`; returns what is active plus the failures.
fn apply(app: &AppHandle, wanted: CaptureShortcuts) -> ShortcutState {
    let gs = app.global_shortcut();
    let mut errors = Vec::new();
    if let Err(e) = gs.unregister_all() {
        log::warn!("global shortcuts: unregister_all failed: {e}");
    }
    for (key, acc) in entries(&wanted) {
        let Some(acc) = acc else { continue };
        let result = Shortcut::from_str(acc)
            .map_err(|e| e.to_string())
            .and_then(|sc| gs.register(sc).map_err(|e| e.to_string()));
        if let Err(message) = result {
            errors.push(ShortcutError {
                key,
                accelerator: acc.to_owned(),
                message,
            });
        }
    }
    if STUDIO_ON.load(Ordering::SeqCst) {
        set_studio_shortcut(app, true);
    }
    ShortcutState {
        shortcuts: wanted,
        errors,
    }
}

/// Stops a running screen recording; otherwise tells the window to start a capture (`capture-shortcut`) or a
/// recording (`record-shortcut`). A capture brings the window to the front if it is hidden or minimized; a
/// recording leaves it where it is, so the app being recorded (a full-screen one too) stays on screen, unless the
/// window has something to show first (no recorder installed, no Screen Recording permission).
fn on_shortcut(app: &AppHandle, key: ShortcutKey) {
    // during a screen recording any capture shortcut stops it
    if crate::record::stop_if_recording(app) {
        return;
    }
    let (mode, record) = key.action();
    // background mode with every window closed: as from the menu icon (a window opens for it)
    let Some(window) = crate::windows::focused_window(app) else {
        crate::tray::shortcut_without_window(app, mode, record);
        return;
    };
    let quiet = record
        && sc_capture::available_modes().video_modes.contains(&mode)
        && sc_capture::permission() != sc_capture::Permission::Denied;
    let hidden = !window.is_visible().unwrap_or(true);
    let minimized = window.is_minimized().unwrap_or(false);
    if !quiet && (hidden || minimized) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let event = if record {
        "record-shortcut"
    } else {
        "capture-shortcut"
    };
    let _ = app.emit_to(window.label(), event, ShortcutPayload { mode });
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
                if STUDIO_ON.load(Ordering::SeqCst) && is_studio_shortcut(shortcut) {
                    crate::record::toggle_studio_draw(app);
                    return;
                }
                let key = app
                    .try_state::<ShortcutRuntime>()
                    .and_then(|rt| key_for(&rt.get(), shortcut));
                if let Some(key) = key {
                    on_shortcut(app, key);
                }
            })
            .build(),
    )?;
    let handle = app.handle().clone();
    let state = apply(&handle, load_shortcuts(&handle));
    for e in &state.errors {
        log::warn!(
            "capture shortcut {:?} ({}) not registered: {}",
            e.key,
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
    crate::tray::rebuild(&app);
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
        assert!(Shortcut::from_str("Alt+Shift+PrintScreen").is_ok());
        assert!(Shortcut::from_str("Ctrl+Alt+PrintScreen").is_ok());
        // every default is different
        let accs: Vec<&str> = entries(&d).into_iter().filter_map(|(_, a)| a).collect();
        for (i, a) in accs.iter().enumerate() {
            assert!(!accs[i + 1..].contains(a), "{a} twice");
        }
    }

    #[test]
    fn finds_mode_by_shortcut() {
        let s = CaptureShortcuts {
            region: Some("CommandOrControl+Shift+2".into()),
            window: Some(" ".into()),
            screen: Some("CommandOrControl+Shift+1".into()),
            record_screen: Some("CommandOrControl+Alt+Shift+1".into()),
            ..Default::default()
        };
        let st = state(s, vec![]);
        let pressed = Shortcut::from_str("CommandOrControl+Shift+1").unwrap();
        assert_eq!(key_for(&st, &pressed), Some(ShortcutKey::Screen));
        let rec = Shortcut::from_str("CommandOrControl+Alt+Shift+1").unwrap();
        assert_eq!(key_for(&st, &rec), Some(ShortcutKey::RecordScreen));
        assert_eq!(
            ShortcutKey::RecordScreen.action(),
            (CaptureMode::Screen, true)
        );
        let other = Shortcut::from_str("CommandOrControl+Shift+9").unwrap();
        assert_eq!(key_for(&st, &other), None);
    }

    #[test]
    fn failed_modes_are_skipped() {
        let s = CaptureShortcuts {
            region: Some("Alt+R".into()),
            ..Default::default()
        };
        let err = ShortcutError {
            key: ShortcutKey::Region,
            accelerator: "Alt+R".into(),
            message: "taken".into(),
        };
        let pressed = Shortcut::from_str("Alt+R").unwrap();
        assert_eq!(key_for(&state(s, vec![err]), &pressed), None);
    }

    #[test]
    fn saved_json_roundtrip() {
        let v = serde_json::json!({"region": "Alt+R", "window": null, "screen": null});
        let s: CaptureShortcuts = serde_json::from_value(v).unwrap();
        assert_eq!(s.region.as_deref(), Some("Alt+R"));
        // saved before the record shortcuts existed: they get their defaults
        assert_eq!(s.record_region, default_record_region());
        assert_eq!(s.record_screen, default_record_screen());
        assert_eq!(s.record_window, None);
        // cleared on purpose: stays cleared
        let v = serde_json::json!({"region": null, "window": null, "screen": null,
            "recordRegion": null, "recordWindow": null, "recordScreen": null});
        let s: CaptureShortcuts = serde_json::from_value(v).unwrap();
        assert_eq!(s.record_region, None);
        assert_eq!(
            serde_json::to_value(ShortcutKey::RecordScreen).unwrap(),
            "recordScreen"
        );
    }
}
