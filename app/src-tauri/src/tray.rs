//! System menu icon (macOS menu bar, Windows notification area, Linux tray), the background mode and the launch at
//! login (issue #230).
//!
//! - The icon's menu starts a capture or a recording without bringing a window forward first, so the window is not in
//!   the shot; the editor shows after the capture as usual.
//! - Background mode: when the last window closes, the app keeps running (icon, global shortcuts). On macOS it then
//!   leaves the Dock: only the menu bar icon is left. A capture with no window open opens a hidden one for it.
//!   It is on by default on macOS, where closing the last window (⌘W) is not expected to quit an app (issue #325),
//!   and off by default elsewhere; a stored choice always wins.
//! - macOS: the Dock icon can be hidden (issue #263); with the menu bar icon, that gives four choices: both, menu bar
//!   only, Dock only, none. With none, the global shortcuts and opening the app again bring a window. A hidden Dock
//!   icon still shows while a window is open: macOS gives no menu bar (About, Edit…) to an app out of the Dock.
//! - Launch at login starts the app with [`BACKGROUND_ARG`]: in background mode it then opens no window.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use sc_capture::CaptureMode;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, Wry};

use crate::error::CmdError;
use crate::menu::tr;
use crate::shortcuts::ShortcutKey;

/// Pref: show the icon (absent: shown).
const TRAY_PREF: &str = "app.trayIcon";
/// Pref (macOS): show the Dock icon (absent: shown).
const DOCK_PREF: &str = "app.dockIcon";
/// Pref: keep running when the last window closes (absent: never chosen, see [`BACKGROUND_DEFAULT`]).
const BACKGROUND_PREF: &str = "app.runInBackground";
/// Command-line flag of a launch at login: in background mode, no window opens.
pub const BACKGROUND_ARG: &str = "--background";
const TRAY_ID: &str = "skitchcraft";

/// Background mode of someone who never chose: on for macOS, where an app outlives its last window (issue #325).
const BACKGROUND_DEFAULT: bool = cfg!(target_os = "macos");

/// Background mode, cached for the exit and window events.
static BACKGROUND: AtomicBool = AtomicBool::new(BACKGROUND_DEFAULT);

/// What the icon's menu (or a capture shortcut with no window open) asks a workspace window to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action {
    Capture(CaptureMode),
    Record(CaptureMode),
    Settings,
}

/// The action waiting for a window opened for it (its label): sent once the window's UI listens.
static PENDING: Mutex<Option<(String, Action)>> = Mutex::new(None);

/// The settings the Settings sheet shows. `loginSupported`: this build can launch at login.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraySettings {
    pub tray: bool,
    /// macOS: show the Dock icon. Ignored elsewhere.
    #[serde(default = "shown")]
    pub dock: bool,
    pub background: bool,
    pub launch_at_login: bool,
    #[serde(default)]
    pub login_supported: bool,
}

fn shown() -> bool {
    true
}

fn pref_bool(app: &AppHandle, key: &str, default: bool) -> bool {
    crate::session::pref_value(app, key)
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

/// Background mode from the stored pref: the user's choice when there is one, else the platform's default.
fn background_mode(stored: Option<bool>, default: bool) -> bool {
    stored.unwrap_or(default)
}

/// The background mode to store when the settings are saved with `wanted`, if any. Saving another setting of the sheet
/// sends the mode shown: it is not a choice, and leaves the pref absent so that the platform's default still applies.
fn background_choice(stored: Option<bool>, current: bool, wanted: bool) -> Option<bool> {
    (stored.is_some() || wanted != current).then_some(wanted)
}

fn stored_background(app: &AppHandle) -> Option<bool> {
    crate::session::pref_value(app, BACKGROUND_PREF).and_then(|v| v.as_bool())
}

/// The app keeps running when its last window closes.
pub fn background() -> bool {
    BACKGROUND.load(Ordering::SeqCst)
}

/// Menu item ids and their actions, in menu order (`None`: a separator).
fn menu_actions() -> [Option<(&'static str, Action)>; 7] {
    [
        Some(("tray.region", Action::Capture(CaptureMode::Region))),
        Some(("tray.window", Action::Capture(CaptureMode::Window))),
        Some(("tray.screen", Action::Capture(CaptureMode::Screen))),
        None,
        Some(("tray.recordRegion", Action::Record(CaptureMode::Region))),
        Some(("tray.recordWindow", Action::Record(CaptureMode::Window))),
        Some(("tray.recordScreen", Action::Record(CaptureMode::Screen))),
    ]
}

fn action_for(id: &str) -> Option<Action> {
    menu_actions()
        .into_iter()
        .flatten()
        .find_map(|(i, a)| (i == id).then_some(a))
        .or((id == "tray.settings").then_some(Action::Settings))
}

/// The English label and the shortcut key of a capture item.
fn label_of(action: Action) -> (&'static str, Option<ShortcutKey>) {
    match action {
        Action::Capture(CaptureMode::Region) => ("Capture region", Some(ShortcutKey::Region)),
        Action::Capture(CaptureMode::Window) => ("Capture window", Some(ShortcutKey::Window)),
        Action::Capture(_) => ("Capture screen", Some(ShortcutKey::Screen)),
        Action::Record(CaptureMode::Region) => {
            ("Record region\u{2026}", Some(ShortcutKey::RecordRegion))
        }
        Action::Record(CaptureMode::Window) => {
            ("Record a window\u{2026}", Some(ShortcutKey::RecordWindow))
        }
        Action::Record(_) => ("Record screen", Some(ShortcutKey::RecordScreen)),
        Action::Settings => ("Settings\u{2026}", None),
    }
}

/// The menu: Open SkitchCraft, the capture modes this system has, the recordings, then "Open at login"
/// (a tick), Settings and Quit. Each capture item shows its global shortcut.
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let caps = sc_capture::available_modes();
    let shortcuts = crate::shortcuts::current(app);
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(
        app,
        "tray.open",
        tr("Open SkitchCraft"),
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let mut last_separator = true;
    for entry in menu_actions() {
        let Some((id, action)) = entry else {
            if !last_separator {
                menu.append(&PredefinedMenuItem::separator(app)?)?;
                last_separator = true;
            }
            continue;
        };
        let shown = match action {
            Action::Capture(m) => caps.modes.contains(&m),
            // no recorder yet: region and screen open the setup help (as the shortcuts do)
            Action::Record(m) if caps.video_modes.is_empty() => {
                m != CaptureMode::Window && caps.platform != "other"
            }
            Action::Record(m) => caps.video_modes.contains(&m),
            Action::Settings => true,
        };
        if !shown {
            continue;
        }
        let (en, key) = label_of(action);
        let accel = key.and_then(|k| shortcuts.get(&k).cloned());
        // an accelerator the menu cannot show is left out, not the item
        let item = MenuItem::with_id(app, id, tr(en), true, accel.as_deref())
            .or_else(|_| MenuItem::with_id(app, id, tr(en), true, None::<&str>))?;
        menu.append(&item)?;
        last_separator = false;
    }
    if !last_separator {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    // ticked when the app opens at login; left out where this build cannot (Mac App Store)
    if let Some(on) = login_enabled(app) {
        menu.append(&CheckMenuItem::with_id(
            app,
            "tray.login",
            tr("Open at login"),
            true,
            on,
            None::<&str>,
        )?)?;
    }
    menu.append(&MenuItem::with_id(
        app,
        "tray.settings",
        tr("Settings\u{2026}"),
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "tray.quit",
        tr("Quit SkitchCraft"),
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}

fn icon(app: &AppHandle) -> Option<tauri::image::Image<'static>> {
    // macOS: a template picture (black and clear), drawn in the menu bar's color
    #[cfg(target_os = "macos")]
    {
        let _ = app;
        tauri::image::Image::from_bytes(include_bytes!("../icons/tray-template@2x.png")).ok()
    }
    #[cfg(not(target_os = "macos"))]
    app.default_window_icon().cloned().map(|i| i.to_owned())
}

/// Shows or removes the icon.
fn set_tray(app: &AppHandle, on: bool) {
    if !on {
        app.remove_tray_by_id(TRAY_ID);
        return;
    }
    if app.tray_by_id(TRAY_ID).is_some() {
        rebuild(app);
        return;
    }
    let result = build_menu(app).and_then(|menu| {
        let mut b = TrayIconBuilder::with_id(TRAY_ID)
            .menu(&menu)
            .tooltip("SkitchCraft")
            .show_menu_on_left_click(true)
            .on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
        if let Some(i) = icon(app) {
            // a template on macOS only; the plain icon elsewhere
            b = b.icon_templated(i);
        }
        b.build(app)
    });
    if let Err(e) = result {
        log::warn!("tray icon not shown: {e}");
    }
}

/// Builds the icon's menu again (translations or shortcuts changed).
pub fn rebuild(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    match build_menu(app) {
        Ok(menu) => {
            if let Err(e) = tray.set_menu(Some(menu)) {
                log::warn!("tray menu not updated: {e}");
            }
        }
        Err(e) => log::warn!("tray menu not built: {e}"),
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "tray.open" => open(app),
        "tray.quit" => app.exit(0),
        "tray.login" => toggle_login(app),
        _ => {
            if let Some(action) = action_for(id) {
                run(app, action);
            }
        }
    }
}

/// "Open at login" chosen in the icon's menu: switches it, then the menu shows the real state.
fn toggle_login(app: &AppHandle) {
    if let Some(on) = login_enabled(app)
        && let Err(e) = set_login(app, !on)
    {
        log::warn!("launch at login not changed: {}", e.message);
    }
    rebuild(app);
}

/// Brings a workspace window forward; opens one when none is left.
pub fn open(app: &AppHandle) {
    match workspace(app) {
        Some(w) => reveal(&w),
        None => {
            let _ = crate::windows::open_window(app, Vec::new(), true);
        }
    }
    sync_dock(app);
}

fn reveal(w: &WebviewWindow) {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

/// The window app-level events go to, if any workspace window is open.
fn workspace(app: &AppHandle) -> Option<WebviewWindow> {
    crate::windows::focused_window(app).filter(|w| !crate::record::is_helper(w.label()))
}

/// The capture or recording can start without showing anything first: the tools are there and the Screen Recording
/// permission is not refused (otherwise the window has help to show).
fn quiet(mode: CaptureMode, record: bool) -> bool {
    let caps = sc_capture::available_modes();
    let modes = if record {
        &caps.video_modes
    } else {
        &caps.modes
    };
    modes.contains(&mode) && sc_capture::permission() != sc_capture::Permission::Denied
}

/// Starts `action` in the focused workspace window. A capture or recording leaves the window where it is (hidden,
/// minimized or behind other apps); the capture hides a window that is not on screen until it is done. With no window
/// open, one is opened (hidden when nothing has to be shown first) and the action waits for its UI.
fn run(app: &AppHandle, action: Action) {
    if matches!(action, Action::Capture(_) | Action::Record(_))
        && crate::record::stop_if_recording(app)
    {
        return;
    }
    let silent = match action {
        Action::Capture(m) => quiet(m, false),
        Action::Record(m) => quiet(m, true),
        Action::Settings => false,
    };
    let Some(w) = workspace(app) else {
        match crate::windows::open_window(app, Vec::new(), !silent) {
            Ok(label) => {
                *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some((label, action));
            }
            Err(e) => log::warn!("no window for the tray action: {}", e.message),
        }
        return;
    };
    if !silent {
        reveal(&w);
        sync_dock(app);
    }
    send(app, &w, action);
}

/// A capture shortcut pressed while no window is open (background mode): as from the icon.
pub fn shortcut_without_window(app: &AppHandle, mode: CaptureMode, record: bool) {
    run(
        app,
        if record {
            Action::Record(mode)
        } else {
            Action::Capture(mode)
        },
    );
}

fn send(app: &AppHandle, w: &WebviewWindow, action: Action) {
    // not on screen: the capture hides the window (whatever the setting) and shows it with the picture
    let away = !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false);
    let _ = match action {
        Action::Capture(mode) => app.emit_to(
            w.label(),
            "capture-shortcut",
            json!({ "mode": mode, "hideWindow": away }),
        ),
        Action::Record(mode) => app.emit_to(w.label(), "record-shortcut", json!({ "mode": mode })),
        Action::Settings => app.emit_to(w.label(), "menu-command", json!({ "id": "app.settings" })),
    };
}

/// A window's UI now listens (`ui_ready`): sends the action that waits for it, once its listeners are in place.
pub fn window_ready(w: &WebviewWindow) {
    let action = {
        let mut pending = PENDING.lock().unwrap_or_else(|e| e.into_inner());
        match pending.as_ref() {
            Some((label, a)) if label == w.label() => {
                let a = *a;
                *pending = None;
                a
            }
            _ => return,
        }
    };
    let w = w.clone();
    // the UI subscribes to its events next to `ui_ready`: give the subscriptions a moment
    tauri::async_runtime::spawn(async move {
        let _ = tauri::async_runtime::spawn_blocking(|| {
            std::thread::sleep(std::time::Duration::from_millis(300))
        })
        .await;
        send(w.app_handle(), &w, action);
    });
}

/// The app is in the Dock: the Dock icon is wanted, and a window is on screen or the app quits with its last window.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn in_dock(dock: bool, tray: bool, background: bool, window_shown: bool) -> bool {
    window_shown || (dock && !(background && tray))
}

/// macOS: the app leaves the Dock when no workspace window is on screen and either its Dock icon is turned off or it
/// is in background mode with the menu bar icon (with the Dock icon alone, background mode keeps it in the Dock); it
/// comes back with a window, which needs the Dock for its menu bar. No-op elsewhere.
pub fn sync_dock(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let shown = app
            .webview_windows()
            .values()
            .any(|w| !crate::record::is_helper(w.label()) && w.is_visible().unwrap_or(false));
        let policy = if in_dock(
            pref_bool(app, DOCK_PREF, true),
            pref_bool(app, TRAY_PREF, true),
            background(),
            shown,
        ) {
            tauri::ActivationPolicy::Regular
        } else {
            tauri::ActivationPolicy::Accessory
        };
        let _ = app.set_activation_policy(policy);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The last window closed (`ExitRequested` without a code): true when the app should keep running.
pub fn keep_running(app: &AppHandle) -> bool {
    let any = app
        .webview_windows()
        .keys()
        .any(|l| !crate::record::is_helper(l));
    if any || !background() {
        return false;
    }
    sync_dock(app);
    true
}

// ---------------------------------------------------------------- launch at login

/// The launch-at-login plugin, with the flag that keeps the window closed. Not in the Mac App Store build.
#[cfg(all(desktop, feature = "autostart"))]
pub fn autostart_plugin() -> tauri::plugin::TauriPlugin<Wry> {
    tauri_plugin_autostart::Builder::new()
        .arg(BACKGROUND_ARG)
        .build()
}

#[cfg(feature = "autostart")]
fn login_enabled(app: &AppHandle) -> Option<bool> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().ok()
}
#[cfg(not(feature = "autostart"))]
fn login_enabled(_app: &AppHandle) -> Option<bool> {
    None
}

#[cfg(feature = "autostart")]
fn set_login(app: &AppHandle, on: bool) -> Result<(), CmdError> {
    use tauri_plugin_autostart::ManagerExt;
    let al = app.autolaunch();
    let r = if on { al.enable() } else { al.disable() };
    r.map_err(|e| CmdError::new("io", e.to_string()))
}
#[cfg(not(feature = "autostart"))]
fn set_login(_app: &AppHandle, on: bool) -> Result<(), CmdError> {
    if on {
        Err(CmdError::invalid("this build cannot launch at login"))
    } else {
        Ok(())
    }
}

// ---------------------------------------------------------------- setup and commands

/// Launched at login with [`BACKGROUND_ARG`].
fn launched_in_background() -> bool {
    std::env::args_os().skip(1).any(|a| a == BACKGROUND_ARG)
}

/// Called once from `lib.rs` setup, after the preferences: shows the first window, unless the app was launched at login
/// in background mode (then it stays hidden until it is asked for), then the icon.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let handle = app.handle().clone();
    BACKGROUND.store(
        background_mode(stored_background(&handle), BACKGROUND_DEFAULT),
        Ordering::SeqCst,
    );
    // the first window is created hidden (tauri.*.conf.json): it is shown here, before the icon, which it does not need
    if !(background() && launched_in_background())
        && let Some(w) = app.get_webview_window("main")
    {
        let _ = w.show();
        let _ = w.set_focus();
        crate::startup::log_step("window shown");
    }
    set_tray(&handle, pref_bool(&handle, TRAY_PREF, true));
    sync_dock(&handle);
    Ok(())
}

#[tauri::command]
pub fn tray_settings(app: AppHandle) -> TraySettings {
    let login = login_enabled(&app);
    TraySettings {
        tray: pref_bool(&app, TRAY_PREF, true),
        dock: pref_bool(&app, DOCK_PREF, true),
        background: background(),
        launch_at_login: login.unwrap_or(false),
        login_supported: login.is_some(),
    }
}

/// Saves and applies the settings; returns them as they are now (launch at login can fail).
#[tauri::command]
pub fn set_tray_settings(app: AppHandle, settings: TraySettings) -> Result<TraySettings, CmdError> {
    crate::session::set_pref_value(&app, TRAY_PREF, json!(settings.tray));
    if let Some(choice) =
        background_choice(stored_background(&app), background(), settings.background)
    {
        crate::session::set_pref_value(&app, BACKGROUND_PREF, json!(choice));
    }
    crate::session::set_pref_value(&app, DOCK_PREF, json!(settings.dock));
    BACKGROUND.store(settings.background, Ordering::SeqCst);
    set_tray(&app, settings.tray);
    let login = if login_enabled(&app) != Some(settings.launch_at_login) {
        set_login(&app, settings.launch_at_login)
    } else {
        Ok(())
    };
    sync_dock(&app);
    rebuild(&app);
    login.map(|()| tray_settings(app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_ids_map_to_actions() {
        assert_eq!(
            action_for("tray.region"),
            Some(Action::Capture(CaptureMode::Region))
        );
        assert_eq!(
            action_for("tray.recordScreen"),
            Some(Action::Record(CaptureMode::Screen))
        );
        assert_eq!(action_for("tray.settings"), Some(Action::Settings));
        assert_eq!(action_for("tray.open"), None);
        assert_eq!(action_for("capture.region"), None);
    }

    #[test]
    fn every_capture_item_has_its_shortcut() {
        for (_, action) in menu_actions().into_iter().flatten() {
            assert!(label_of(action).1.is_some(), "{action:?}");
        }
        assert_eq!(label_of(Action::Settings).1, None);
    }

    #[test]
    fn settings_json_is_camel_case() {
        let s: TraySettings = serde_json::from_value(
            json!({"tray": true, "background": false, "launchAtLogin": true}),
        )
        .unwrap();
        assert!(s.launch_at_login && !s.login_supported && s.dock);
        assert_eq!(
            serde_json::to_value(&s).unwrap()["loginSupported"],
            json!(false)
        );
    }

    #[test]
    fn background_mode_keeps_a_stored_choice() {
        // never chosen: the platform's default (on for macOS, off elsewhere)
        assert!(background_mode(None, true));
        assert!(!background_mode(None, false));
        assert_eq!(BACKGROUND_DEFAULT, cfg!(target_os = "macos"));
        // chosen: kept, whatever the default
        for default in [true, false] {
            assert!(background_mode(Some(true), default));
            assert!(!background_mode(Some(false), default));
        }
    }

    #[test]
    fn background_mode_is_stored_only_when_chosen() {
        // another setting saved with the mode shown: nothing stored, the default still applies
        assert_eq!(background_choice(None, true, true), None);
        assert_eq!(background_choice(None, false, false), None);
        // the checkbox changed: stored, in both directions
        assert_eq!(background_choice(None, true, false), Some(false));
        assert_eq!(background_choice(None, false, true), Some(true));
        // once stored, it follows the settings
        for current in [true, false] {
            for wanted in [true, false] {
                assert_eq!(
                    background_choice(Some(current), current, wanted),
                    Some(wanted)
                );
            }
        }
    }

    #[test]
    fn dock_icon_follows_pref_and_background_mode() {
        // both icons: in the Dock, except in background mode with no window
        assert!(in_dock(true, true, false, false));
        assert!(in_dock(true, true, true, true));
        assert!(!in_dock(true, true, true, false));
        // Dock icon alone: background mode keeps it in the Dock
        assert!(in_dock(true, false, true, false));
        assert!(in_dock(true, false, false, false));
        // Dock icon off: only while a window is open (macOS shows the app menu only for apps in the Dock)
        for tray in [true, false] {
            assert!(in_dock(false, tray, false, true));
            assert!(in_dock(false, tray, true, true));
            assert!(!in_dock(false, tray, false, false));
            assert!(!in_dock(false, tray, true, false));
        }
    }
}
