//! Windows, launch paths, file-open events, single instance and the quit flow. Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Commands: files and windows".

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

use serde_json::json;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
    WindowEvent,
};

use crate::error::CmdError;
use crate::window_size;

/// Per-window bookkeeping, managed in `lib.rs` before any window exists.
#[derive(Default)]
pub struct WindowsState {
    /// Paths waiting for a window to ask for them, by window label.
    initial: Mutex<HashMap<String, Vec<String>>>,
    /// Unsaved item count by window label.
    dirty: Mutex<HashMap<String, u32>>,
    /// Label of the window that was focused most recently.
    last_focused: Mutex<Option<String>>,
    /// The screen (its top-left corner) each workspace window was last seen on.
    screens: Mutex<HashMap<String, (i32, i32)>>,
    /// Workspace windows being moved: count of move events so far, and whether the window was made opaque.
    moves: Mutex<HashMap<String, (u64, bool)>>,
    /// Labels of windows that listen for `open-paths` (they called `ui_ready`).
    ready: Mutex<HashSet<String>>,
    /// Set once any window has called `ui_ready`; before that the app is still starting.
    started: AtomicBool,
    /// Set by `confirm_quit`: the user agreed to discard unsaved changes.
    quit_confirmed: AtomicBool,
    /// Last number used in a `w<N>` label.
    counter: AtomicU32,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl WindowsState {
    fn queue(&self, label: &str, paths: Vec<String>) {
        if !paths.is_empty() {
            lock(&self.initial)
                .entry(label.to_owned())
                .or_default()
                .extend(paths);
        }
    }

    /// Decides how `open-paths` reaches `label`: true = emit now, false = queued until `ui_ready`.
    fn route_open(&self, label: &str, paths: &mut Vec<String>) -> bool {
        let ready = lock(&self.ready);
        if ready.contains(label) {
            return true;
        }
        self.queue(label, std::mem::take(paths));
        false
    }

    /// Marks `label` as listening and returns its queued paths.
    fn mark_ready(&self, label: &str) -> Vec<String> {
        let mut ready = lock(&self.ready);
        ready.insert(label.to_owned());
        self.started.store(true, Ordering::SeqCst);
        self.take(label)
    }

    fn take(&self, label: &str) -> Vec<String> {
        lock(&self.initial).remove(label).unwrap_or_default()
    }

    fn set_dirty(&self, label: &str, count: u32) {
        let mut map = lock(&self.dirty);
        if count == 0 {
            map.remove(label);
        } else {
            map.insert(label.to_owned(), count);
        }
    }

    fn total_dirty(&self) -> u32 {
        lock(&self.dirty).values().sum()
    }

    fn forget(&self, label: &str) {
        lock(&self.initial).remove(label);
        lock(&self.dirty).remove(label);
        lock(&self.ready).remove(label);
        let mut last = lock(&self.last_focused);
        if last.as_deref() == Some(label) {
            *last = None;
        }
    }
}

/// Called once from `lib.rs` setup: hands the command-line paths over to the `main` window.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let state = app.state::<WindowsState>();
    let launch = std::mem::take(&mut *lock(
        &app.state::<std::sync::Arc<crate::state::AppState>>()
            .initial_paths,
    ));
    state.queue("main", launch);
    // the main window is built from the configuration, still hidden here
    window_size::load(app.handle());
    if let Some(w) = app.get_webview_window("main") {
        let (width, height) = window_size::opening(app.handle(), "main");
        let _ = w.set_size(tauri::LogicalSize::new(width, height));
        let _ = w.center();
    }
    for w in app.webview_windows().values() {
        enable_full_screen(w);
        keep_painting(w);
    }
    Ok(())
}

/// Brings `w` to the front.
pub(crate) fn reveal(w: &WebviewWindow) {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

/// Brings `w` to the front after a capture, also when another app is active: the last area captured again with Enter
/// (a global shortcut on macOS) never activates this app, as a click on an overlay does.
pub(crate) fn reveal_after_capture(w: &WebviewWindow) {
    reveal(w);
    #[cfg(target_os = "macos")]
    keep_activating(w.clone());
}

/// macOS can ignore an app that activates itself while another one is active, above all right after its activation policy
/// changed (the pickers do that): the window goes above the other apps' anyway, and the app asks again for a moment,
/// until it is active or the window is hidden again (another capture).
#[cfg(target_os = "macos")]
fn keep_activating(w: WebviewWindow) {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;
    const TRIES: u32 = 5;
    const EVERY: Duration = Duration::from_millis(100);
    std::thread::spawn(move || {
        let done = Arc::new(AtomicBool::new(false));
        for _ in 0..TRIES {
            let (window, over) = (w.clone(), done.clone());
            let _ = w.run_on_main_thread(move || {
                use objc2_app_kit::{NSApplication, NSWindow};
                use objc2_foundation::MainThreadMarker;
                let (Some(mtm), Ok(ptr)) = (MainThreadMarker::new(), window.ns_window()) else {
                    return;
                };
                if ptr.is_null() {
                    return;
                }
                // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
                let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
                if NSApplication::sharedApplication(mtm).isActive() || !ns.isVisible() {
                    over.store(true, Ordering::SeqCst);
                    return;
                }
                ns.orderFrontRegardless();
                let _ = window.set_focus();
            });
            std::thread::sleep(EVERY);
            if done.load(Ordering::SeqCst) {
                return;
            }
        }
    });
}

/// Delivers `open-paths` to the focused window (else last focused, else `main`). A window that has
/// not called `ui_ready` yet gets the paths queued instead. With no window at all they are queued
/// for `main` while the app starts, and open a new window afterwards.
fn open_paths_in_focused(app: &AppHandle, mut paths: Vec<String>) {
    let Some(state) = app.try_state::<WindowsState>() else {
        return;
    };
    match focused_window(app) {
        Some(w) => {
            if state.route_open(w.label(), &mut paths) {
                let _ = app.emit_to(w.label(), "open-paths", json!({ "paths": paths }));
            }
            reveal(&w);
        }
        None if state.started.load(Ordering::SeqCst) => {
            let _ = open_window(app, paths, true);
        }
        None => state.queue("main", paths),
    }
}

/// Whether a window has called `ui_ready` already (false while the app starts).
pub(crate) fn started(app: &AppHandle) -> bool {
    app.try_state::<WindowsState>()
        .is_some_and(|s| s.started.load(Ordering::SeqCst))
}

/// argv with relative paths made absolute against the second launch's working directory.
#[cfg(desktop)]
fn resolve_args(argv: Vec<String>, cwd: &str) -> Vec<std::ffi::OsString> {
    argv.into_iter()
        .enumerate()
        .map(|(i, a)| {
            let p = std::path::Path::new(&a);
            // a `skitchcraft:` link or a `file:` URL (desktop files pass `%U`) is not a relative path
            if i > 0 && p.is_relative() && !crate::deep_link::is_link(&a) && !a.starts_with("file:")
            {
                std::path::Path::new(cwd).join(p).into_os_string()
            } else {
                a.into()
            }
        })
        .collect()
}

/// Single-instance plugin (registered first in `lib.rs`): forwards a second launch's paths as `open-paths`, and its
/// `skitchcraft:` links (Windows and Linux start the app again with the link as an argument) to `deep_link`.
#[cfg(desktop)]
pub fn single_instance_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_single_instance::init(|app, argv, cwd| {
        let links = argv.iter().skip(1).any(|a| crate::deep_link::is_link(a));
        // a link brings the app to the front itself
        crate::deep_link::handle_args(app, &argv);
        let paths = crate::initial_paths_from_args(resolve_args(argv, &cwd));
        if !paths.is_empty() {
            open_paths_in_focused(app, paths);
        } else if !links {
            // brings a window forward; opens one when every window was closed (background mode)
            crate::tray::open(app);
        }
    })
}

/// The window that should receive app-level events (`open-paths`, `menu-command`, `capture-shortcut`):
/// the focused workspace window, else the last focused one, else `main`. Shared helper for other modules.
pub fn focused_window(app: &AppHandle) -> Option<WebviewWindow> {
    let windows = app.webview_windows();
    let last = app
        .try_state::<WindowsState>()
        .and_then(|s| lock(&s.last_focused).clone());
    // the recording overlay and bar are not workspaces
    let workspace = |w: &&WebviewWindow| !crate::record::is_helper(w.label());
    windows
        .values()
        .filter(workspace)
        .find(|w| w.is_focused().unwrap_or(false))
        .cloned()
        .or_else(|| last.and_then(|l| windows.get(&l).cloned()))
        .or_else(|| windows.get("main").cloned())
        .or_else(|| windows.values().find(workspace).cloned())
}

/// Windows the user drags from a screen to another: the workspaces, and the pinned pictures (see-through too). The
/// recording helpers stay where they open.
fn changes_screen(label: &str) -> bool {
    !crate::record::is_helper(label) || crate::pin::is_pin(label)
}

/// Window events (`Builder::on_window_event` in `lib.rs`): focus tracking and cleanup.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let Some(state) = window.try_state::<WindowsState>() else {
        return;
    };
    match event {
        WindowEvent::Focused(true) if !crate::record::is_helper(window.label()) => {
            *lock(&state.last_focused) = Some(window.label().to_owned());
            // the Dock icon comes back with a window (not during a recording: record_screen puts it back after)
            if !crate::record::busy(window.app_handle()) {
                crate::tray::sync_dock(window.app_handle());
            }
            crate::menu::screens_changed(window.app_handle());
        }
        // a transparent web view moved to a screen of another scale can stay blank (the window looks gone) until
        // it is laid out again: a one-point size nudge makes it paint at the new scale
        WindowEvent::ScaleFactorChanged { .. } if changes_screen(window.label()) => {
            nudge_size(window);
        }
        // the same on any other screen, even one of the same scale. While it is dragged over two screens or onto
        // another one, the window is opaque: the transparent window left trails of old frames there.
        WindowEvent::Moved(_) if changes_screen(window.label()) => {
            let Some(here) = screen_of(window) else {
                return;
            };
            let label = window.label().to_owned();
            let from = *lock(&state.screens).entry(label.clone()).or_insert(here);
            let crossing = here != from || screens_under(window) > 1;
            let seq = {
                let mut moves = lock(&state.moves);
                let m = moves.entry(label.clone()).or_insert((0, false));
                m.0 += 1;
                if crossing && !m.1 {
                    m.1 = true;
                    set_opaque(window, true);
                }
                m.0
            };
            let w = window.clone();
            // the move is over once no move event came for a moment
            tauri::async_runtime::spawn(async move {
                let _ = tauri::async_runtime::spawn_blocking(|| {
                    std::thread::sleep(std::time::Duration::from_millis(MOVE_SETTLE_MS))
                })
                .await;
                let Some(state) = w.try_state::<WindowsState>() else {
                    return;
                };
                let opaque = {
                    let mut moves = lock(&state.moves);
                    if moves.get(&label).is_none_or(|m| m.0 != seq) {
                        return;
                    }
                    moves.remove(&label).is_some_and(|m| m.1)
                };
                if opaque {
                    let ww = w.clone();
                    let _ = w.run_on_main_thread(move || set_opaque(&ww, false));
                }
                let Some(now) = screen_of(&w) else {
                    return;
                };
                let before = lock(&state.screens).insert(label, now);
                if opaque || before.is_some_and(|b| b != now) {
                    nudge_size(&w);
                }
            });
        }
        WindowEvent::Resized(size) if !crate::record::is_helper(window.label()) => {
            window_size::resized(window, *size);
        }
        WindowEvent::Destroyed => {
            if !crate::record::is_helper(window.label()) {
                window_size::save(window.app_handle());
            }
            lock(&state.screens).remove(window.label());
            lock(&state.moves).remove(window.label());
            state.forget(window.label());
            forget_full_screen(window.app_handle(), window.label());
            crate::files::drop_window(window.app_handle(), window.label());
            crate::pin::forget(window.app_handle(), window.label());
            if !crate::record::is_helper(window.label())
                && !crate::record::busy(window.app_handle())
            {
                crate::tray::sync_dock(window.app_handle());
            }
        }
        _ => {}
    }
}

/// WebKit stops painting a web view whose window macOS reports as hidden (occluded). A transparent window moved to
/// another screen has nothing drawn there yet, so it can be reported hidden, never paints, and stays invisible (the
/// window looks gone). The workspace's web view keeps painting whatever the window's occlusion state.
///
/// The setter is a private WebKit API: the Mac App Store build leaves out the `webkit-private` feature, so there this
/// does nothing (docs/app-store.md).
pub fn keep_painting(w: &WebviewWindow) {
    #[cfg(all(target_os = "macos", feature = "webkit-private"))]
    let _ = w.with_webview(|wv| {
        use objc2::runtime::{AnyObject, Bool};
        use objc2::{msg_send, sel};
        let ptr = wv.inner().cast::<AnyObject>();
        if ptr.is_null() {
            return;
        }
        // SAFETY: wry hands out its WKWebView, on the main thread. The setter is WebKit's own (private), so it is only
        // called when the view answers to it.
        unsafe {
            let view = &*ptr;
            let set = sel!(_setWindowOcclusionDetectionEnabled:);
            let known: Bool = msg_send![view, respondsToSelector: set];
            if known.as_bool() {
                let _: () = msg_send![view, _setWindowOcclusionDetectionEnabled: Bool::NO];
            }
        }
    });
    #[cfg(not(all(target_os = "macos", feature = "webkit-private")))]
    let _ = w;
}

/// How long after the last move event a window counts as no longer moving.
const MOVE_SETTLE_MS: u64 = 250;

/// The screen (its top-left corner) the window is on.
fn screen_of(window: &Window) -> Option<(i32, i32)> {
    let m = window.current_monitor().ok()??;
    Some((m.position().x, m.position().y))
}

/// How many screens the window overlaps.
fn screens_under(window: &Window) -> usize {
    let (Ok(p), Ok(s), Ok(ms)) = (
        window.outer_position(),
        window.outer_size(),
        window.available_monitors(),
    ) else {
        return 1;
    };
    let (x0, y0) = (i64::from(p.x), i64::from(p.y));
    let (x1, y1) = (x0 + i64::from(s.width), y0 + i64::from(s.height));
    ms.iter()
        .filter(|m| {
            let (mx, my) = (i64::from(m.position().x), i64::from(m.position().y));
            let (mw, mh) = (i64::from(m.size().width), i64::from(m.size().height));
            x0 < mx + mw && mx < x1 && y0 < my + mh && my < y1
        })
        .count()
}

/// Makes the (transparent) window opaque, with the system's window background, or transparent again. Main thread.
fn set_opaque(window: &Window, opaque: bool) {
    #[cfg(target_os = "macos")]
    {
        use objc2::runtime::{AnyObject, Bool};
        use objc2::{class, msg_send};
        let Ok(ptr) = window.ns_window() else {
            return;
        };
        if ptr.is_null() {
            return;
        }
        // SAFETY: tao's NSWindow, used on the main thread; NSColor's class methods return autoreleased colors that
        // the window retains when set.
        unsafe {
            let w = &*ptr.cast::<AnyObject>();
            let color: *mut AnyObject = if opaque {
                msg_send![class!(NSColor), windowBackgroundColor]
            } else {
                msg_send![class!(NSColor), clearColor]
            };
            let _: () = msg_send![w, setBackgroundColor: color];
            let _: () = msg_send![w, setOpaque: Bool::new(opaque)];
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, opaque);
}

/// Resizes the window by one point and back, so its web view lays out and paints again.
fn nudge_size(window: &Window) {
    let Ok(scale) = window.scale_factor() else {
        return;
    };
    let Ok(size) = window.inner_size() else {
        return;
    };
    let s = size.to_logical::<f64>(scale);
    let w = window.clone();
    // after the system has finished moving the window to the other screen
    tauri::async_runtime::spawn(async move {
        let _ = tauri::async_runtime::spawn_blocking(|| {
            std::thread::sleep(std::time::Duration::from_millis(60))
        })
        .await;
        let _ = w.set_size(tauri::LogicalSize::new(s.width + 1.0, s.height));
        let _ = w.set_size(tauri::LogicalSize::new(s.width, s.height));
    });
}

/// `file://` URLs as existing local paths.
#[cfg(target_os = "macos")]
fn paths_from_urls(urls: &[tauri::Url]) -> Vec<String> {
    urls.iter()
        .filter(|u| u.scheme() == "file")
        .filter_map(|u| u.to_file_path().ok())
        .filter(|p| p.exists())
        .filter_map(|p| p.into_os_string().into_string().ok())
        .collect()
}

/// Run-loop events (`Opened` file URLs on macOS, `ExitRequested`), called from `lib.rs`.
pub fn on_run_event(app: &AppHandle, event: &RunEvent) {
    let Some(state) = app.try_state::<WindowsState>() else {
        return;
    };
    match event {
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            for url in urls
                .iter()
                .filter(|u| u.scheme() == crate::deep_link::SCHEME)
            {
                crate::deep_link::handle(app, url.as_str());
            }
            let paths = paths_from_urls(urls);
            if paths.is_empty() {
                return;
            }
            open_paths_in_focused(app, paths);
        }
        // the Dock icon clicked, or the app opened again from the Finder, with no window on screen (pinned pictures
        // are not windows to come back to)
        #[cfg(target_os = "macos")]
        RunEvent::Reopen {
            has_visible_windows,
            ..
        } if !*has_visible_windows || crate::pin::only_pins_visible(app) => crate::tray::open(app),
        // the last window closed: background mode keeps the app running (menu icon, global shortcuts)
        RunEvent::ExitRequested {
            api, code: None, ..
        } if crate::tray::keep_running(app) => {
            api.prevent_exit();
        }
        RunEvent::Exit => window_size::save(app),
        RunEvent::ExitRequested { api, .. } => {
            let unsaved = state.total_dirty();
            if unsaved > 0 && !state.quit_confirmed.load(Ordering::SeqCst) {
                api.prevent_exit();
                if let Some(w) = focused_window(app) {
                    let _ = app.emit_to(w.label(), "quit-requested", json!({ "unsaved": unsaved }));
                    reveal(&w);
                }
            }
        }
        _ => {}
    }
}

/// Paths queued for the calling window (command line, `new_window`, early `Opened` events), then cleared.
#[tauri::command]
pub fn take_initial_paths(
    window: WebviewWindow,
    state: tauri::State<'_, WindowsState>,
) -> Vec<String> {
    state.take(window.label())
}

/// The calling window now listens for `open-paths`; returns (and clears) the paths queued for it.
#[tauri::command]
pub fn ui_ready(window: WebviewWindow, state: tauri::State<'_, WindowsState>) -> Vec<String> {
    crate::startup::log_step("UI ready");
    let paths = state.mark_ready(window.label());
    crate::tray::window_ready(&window);
    paths
}

/// Builds a workspace window `w<N>` that will open `paths`; returns its label. `visible: false`: it stays hidden until
/// something shows it (a capture started from the menu icon with no window open).
pub(crate) fn open_window(
    app: &AppHandle,
    paths: Vec<String>,
    visible: bool,
) -> Result<String, CmdError> {
    let state = app.state::<WindowsState>();
    let label = loop {
        let n = state.counter.fetch_add(1, Ordering::SeqCst) + 1;
        let label = format!("w{n}");
        if app.get_webview_window(&label).is_none() {
            break label;
        }
    };
    state.queue(&label, paths);
    let (width, height) = window_size::opening(app, &label);
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::default())
        .title("SkitchCraft")
        .inner_size(width, height)
        .min_inner_size(window_size::MIN.0, window_size::MIN.1)
        .visible(visible);
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        // transparent below the status bar: the drag tab hangs out of the window (see tauri.macos.conf.json)
        .transparent(true)
        // resized from the visible border by the UI (set_window_frame), not from the invisible window edge
        .resizable(false)
        // the native shadow would outline the transparent area around the tab; the UI draws its own edge
        .shadow(false);
    // no system frame: the UI draws the title bar with the menus and window buttons, in its own colors; transparent
    // below the status bar so the drag tab hangs out of the window (see tauri.windows.conf.json)
    #[cfg(target_os = "windows")]
    let builder = builder
        .decorations(false)
        .transparent(true)
        // the native shadow and border would outline the transparent area around the tab; the UI draws its own edge
        .shadow(false);
    // as on Windows: the UI draws the title bar with the menus; the window is transparent below the status bar when it
    // can be (linux_see_through), else the UI paints it whole
    #[cfg(target_os = "linux")]
    let builder = builder
        .decorations(false)
        .transparent(linux_see_through())
        .initialization_script(see_through_script());
    match builder.build() {
        Ok(w) => {
            enable_full_screen(&w);
            keep_painting(&w);
            Ok(label)
        }
        Err(e) => {
            state.take(&label);
            Err(CmdError::new("io", format!("could not open a window: {e}")))
        }
    }
}

/// Opens a new workspace window that will open `paths`; returns its label.
#[tauri::command]
pub async fn new_window(app: AppHandle, paths: Vec<String>) -> Result<String, CmdError> {
    open_window(&app, paths, true)
}

/// The calling window's number of items with unsaved changes (drives the quit confirmation).
#[tauri::command]
pub fn set_window_dirty(window: WebviewWindow, state: tauri::State<'_, WindowsState>, count: u32) {
    state.set_dirty(window.label(), count);
}

/// Quits after the user confirmed discarding unsaved changes.
#[tauri::command]
pub async fn confirm_quit(app: AppHandle) -> Result<(), CmdError> {
    if let Some(state) = app.try_state::<WindowsState>() {
        state.quit_confirmed.store(true, Ordering::SeqCst);
    }
    let a = app.clone();
    crate::commands::blocking(move || {
        crate::session::discard_own_recovery(&a);
        Ok(())
    })
    .await?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn top_edge_stops_below_the_menu_bar() {
        assert_eq!(clamp_top(10.0, 800.0, Some(25.0)), (25.0, 785.0));
        assert_eq!(clamp_top(40.0, 800.0, Some(25.0)), (40.0, 800.0));
        assert_eq!(clamp_top(-50.0, 800.0, None), (-50.0, 800.0));
    }

    #[test]
    fn workspaces_and_pins_are_repainted_on_another_screen() {
        assert!(changes_screen("main") && changes_screen("w2") && changes_screen("pin-1"));
        assert!(!changes_screen("rec-bar") && !changes_screen("rec-camera"));
    }

    #[test]
    fn queued_paths_are_per_label_and_taken_once() {
        let s = WindowsState::default();
        s.queue("main", vec!["a".into()]);
        s.queue("main", vec!["b".into()]);
        s.queue("w1", vec!["c".into()]);
        s.queue("w2", Vec::new());
        assert_eq!(s.take("main"), ["a", "b"]);
        assert!(s.take("main").is_empty());
        assert_eq!(s.take("w1"), ["c"]);
        assert!(s.take("w2").is_empty());
    }

    #[test]
    fn dirty_counts_sum_and_clear() {
        let s = WindowsState::default();
        s.set_dirty("main", 2);
        s.set_dirty("w1", 1);
        assert_eq!(s.total_dirty(), 3);
        s.set_dirty("w1", 0);
        assert_eq!(s.total_dirty(), 2);
        s.forget("main");
        assert_eq!(s.total_dirty(), 0);
    }

    #[test]
    fn forget_clears_last_focused_only_for_that_window() {
        let s = WindowsState::default();
        *lock(&s.last_focused) = Some("w1".into());
        s.forget("main");
        assert_eq!(lock(&s.last_focused).as_deref(), Some("w1"));
        s.forget("w1");
        assert!(lock(&s.last_focused).is_none());
    }

    #[test]
    fn open_paths_queue_until_the_window_is_ready() {
        let s = WindowsState::default();
        let mut p = vec!["a".to_string()];
        assert!(!s.route_open("main", &mut p));
        assert_eq!(s.mark_ready("main"), ["a"]);
        assert!(s.started.load(Ordering::SeqCst));
        let mut p = vec!["b".to_string()];
        assert!(s.route_open("main", &mut p));
        assert_eq!(p, ["b"]);
        s.forget("main");
        let mut p = vec!["c".to_string()];
        assert!(!s.route_open("main", &mut p));
    }

    #[cfg(desktop)]
    #[test]
    fn relative_args_resolve_against_cwd() {
        let got = resolve_args(
            vec!["app".into(), "a.png".into(), "/abs/b.png".into()],
            "/work",
        );
        assert_eq!(got[0], "app");
        assert_eq!(
            got[1],
            std::path::Path::new("/work").join("a.png").into_os_string()
        );
        assert_eq!(got[2], "/abs/b.png");
    }
}

/// The calling window's frame in logical px: outer position (top-left) and inner size, in the coordinates
/// `set_window_frame` takes. The UI reads it when a resize starts (the page's own screen position is not reliable).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowFrame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// The top of the usable area of the window's screen (below the macOS menu bar): the top edge cannot go higher.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top: Option<f64>,
}

/// The top of the usable area of the window's screen, logical px (`None` when unknown).
fn work_top(window: &tauri::WebviewWindow) -> Option<f64> {
    let m = window.current_monitor().ok()??;
    Some(m.work_area().position.to_logical::<f64>(m.scale_factor()).y)
}

/// A top edge dragged above `top` stops there: the window keeps its bottom edge and is no taller than the room.
fn clamp_top(y: f64, height: f64, top: Option<f64>) -> (f64, f64) {
    match top {
        Some(t) if y < t => (t, height - (t - y)),
        _ => (y, height),
    }
}

#[tauri::command]
pub fn window_frame(window: tauri::WebviewWindow) -> Result<WindowFrame, CmdError> {
    let io = |e: tauri::Error| CmdError::new("io", e.to_string());
    let scale = window.scale_factor().map_err(io)?;
    let pos = window
        .outer_position()
        .map_err(io)?
        .to_logical::<f64>(scale);
    let size = window.inner_size().map_err(io)?.to_logical::<f64>(scale);
    Ok(WindowFrame {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        top: work_top(&window),
    })
}

/// Resizes the calling window (logical px) and, when `x` / `y` are given (dragging the top or left edge), moves it.
/// The macOS window is transparent below the status bar, so the UI resizes it from its visible border itself (tao
/// cannot start a native resize on macOS).
#[tauri::command]
pub fn set_window_frame(
    window: tauri::WebviewWindow,
    x: Option<f64>,
    y: Option<f64>,
    width: f64,
    height: f64,
) -> Result<(), CmdError> {
    let finite = [width, height]
        .iter()
        .chain(x.iter())
        .chain(y.iter())
        .all(|v| v.is_finite());
    if !finite || width < 100.0 || height < 100.0 {
        return Err(CmdError::invalid("invalid window frame"));
    }
    let io = |e: tauri::Error| CmdError::new("io", e.to_string());
    // the system keeps a window below the menu bar: asking for more moved its bottom edge instead
    let (y, height) = match y {
        Some(v) => {
            let (v, h) = clamp_top(v, height, work_top(&window));
            (Some(v), h.max(100.0))
        }
        None => (None, height),
    };
    if x.is_some() || y.is_some() {
        let scale = window.scale_factor().map_err(io)?;
        let cur = window
            .outer_position()
            .map_err(io)?
            .to_logical::<f64>(scale);
        window
            .set_position(tauri::LogicalPosition::new(
                x.unwrap_or(cur.x),
                y.unwrap_or(cur.y),
            ))
            .map_err(io)?;
    }
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(io)?;
    Ok(())
}

// ---------------------------------------------------------------- fill the screen, full screen

/// Frames windows had before "fill the screen" (logical px), by window label.
static FILLED: Mutex<Option<HashMap<String, WindowFrame>>> = Mutex::new(None);

/// Fills the screen's usable area with the calling window, or puts it back where it was. Returns true when filled.
#[tauri::command]
pub fn toggle_fill_screen(window: tauri::WebviewWindow) -> Result<bool, CmdError> {
    let io = |e: tauri::Error| CmdError::new("io", e.to_string());
    let mut filled = FILLED.lock().unwrap_or_else(|e| e.into_inner());
    let map = filled.get_or_insert_with(HashMap::new);
    if let Some(prev) = map.remove(window.label()) {
        window
            .set_position(tauri::LogicalPosition::new(prev.x, prev.y))
            .map_err(io)?;
        window
            .set_size(tauri::LogicalSize::new(prev.width, prev.height))
            .map_err(io)?;
        return Ok(false);
    }
    let monitor = window
        .current_monitor()
        .map_err(io)?
        .ok_or_else(|| CmdError::new("io", "no screen"))?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let pos = area.position.to_logical::<f64>(scale);
    let size = area.size.to_logical::<f64>(scale);
    let current = window_frame(window.clone())?;
    map.insert(window.label().to_owned(), current);
    window
        .set_position(tauri::LogicalPosition::new(pos.x, pos.y))
        .map_err(io)?;
    window
        .set_size(tauri::LogicalSize::new(size.width, size.height))
        .map_err(io)?;
    Ok(true)
}

/// Enters or leaves the real (native) full screen. Returns true when entering.
///
/// On macOS the "resizable while in full screen" rule lives in the notification observers of `enable_full_screen`, so
/// this path, the green button, the Window menu and Mission Control all behave the same.
#[tauri::command]
pub fn toggle_full_screen(window: tauri::WebviewWindow) -> Result<bool, CmdError> {
    let io = |e: tauri::Error| CmdError::new("io", e.to_string());
    let on = !window.is_fullscreen().map_err(io)?;
    window.set_fullscreen(on).map_err(io)?;
    Ok(on)
}

// ---------------------------------------------------------------- drag out

/// Makes the calling window step aside while a file is dragged out of it (`faded`), or brings it back, so the file can
/// be dropped anywhere on the screen, also where the window was.
///
/// - macOS: the window fades out and lets the mouse through; it stays in place, so the drag goes on undisturbed.
/// - Linux: the same, at once (the fade needs a compositor; without one the window still lets the mouse through).
/// - Windows: the window is hidden, then shown again.
#[tauri::command]
pub fn set_drag_faded(window: tauri::WebviewWindow, faded: bool) -> Result<(), CmdError> {
    let io = |e: tauri::Error| CmdError::new("io", e.to_string());
    #[cfg(target_os = "macos")]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || {
                use objc2_app_kit::{NSAnimatablePropertyContainer, NSWindow};
                let Ok(ptr) = w.ns_window() else { return };
                if ptr.is_null() {
                    return;
                }
                // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
                let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
                ns.setIgnoresMouseEvents(faded);
                ns.animator().setAlphaValue(if faded { 0.0 } else { 1.0 });
            })
            .map_err(io)
    }
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::WidgetExt;
        window.set_ignore_cursor_events(faded).map_err(io)?;
        window
            .gtk_window()
            .map_err(io)?
            .set_opacity(if faded { 0.0 } else { 1.0 });
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        if faded { window.hide() } else { window.show() }.map_err(io)
    }
}

/// Whether the calling window really is see-through where the page is transparent, so the drag tab can hang out of
/// it; macOS and Windows always are. On Linux the window was made transparent only when [`linux_see_through`] said
/// so, and it must have got the screen's RGBA visual.
#[tauri::command]
pub fn window_transparent(window: tauri::WebviewWindow) -> bool {
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::WidgetExt;
        if !linux_see_through() {
            return false;
        }
        let Ok(w) = window.gtk_window() else {
            return false;
        };
        let rgba = w.screen().and_then(|s| s.rgba_visual());
        rgba.is_some_and(|v| w.visual().as_ref() == Some(&v))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        true
    }
}

/// Linux: whether windows can be see-through below the status bar. That needs a compositor (always there on
/// Wayland; optional on X11, where the transparent area would be black without one) and GL: WebKitGTK rendering in
/// software ("Disabled hardware acceleration because GTK failed to initialize GL") leaves patches of a transparent
/// window unpainted. Looked up once, on the main thread, before the first window is built: a window is made
/// transparent, or not, when it is built.
#[cfg(target_os = "linux")]
pub fn linux_see_through() -> bool {
    static SEE_THROUGH: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *SEE_THROUGH.get_or_init(|| {
        use gtk::prelude::{GtkWindowExt, WidgetExt, WidgetExtManual};
        // software compositing asked for (a workaround for broken drivers): the same unpainted patches
        if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_some_and(|v| v != "0") {
            return false;
        }
        if !gtk::gdk::Screen::default().is_some_and(|s| s.is_composited()) {
            return false;
        }
        // a hidden window, only to ask GTK for a GL context
        let probe = gtk::Window::new(gtk::WindowType::Popup);
        probe.set_default_size(1, 1);
        probe.realize();
        let gl = WidgetExt::window(&probe)
            .and_then(|g| g.create_gl_context().ok())
            .is_some_and(|c| c.realize().is_ok());
        // SAFETY: the probe window is ours, never shown, and no reference to it is kept.
        unsafe { probe.destroy() };
        if !gl {
            log::info!("no GL for GTK: windows stay opaque");
        }
        gl
    })
}

/// Linux: run in each workspace window before its page loads. Tells the page whether the window is see-through, so the
/// start screen of `index.html` and the first frame of the UI have the window's shape (App.tsx asks
/// [`window_transparent`] after that). macOS and Windows windows always are.
#[cfg(target_os = "linux")]
fn see_through_script() -> String {
    format!("window.__SC_SEE_THROUGH__ = {};", linux_see_through())
}

/// Linux: builds the main window from the configuration (`create: false` in tauri.linux.conf.json), transparent
/// only when [`linux_see_through`].
#[cfg(target_os = "linux")]
pub fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
    else {
        return Ok(());
    };
    WebviewWindowBuilder::from_config(app.handle(), &config)?
        .transparent(linux_see_through())
        .initialization_script(see_through_script())
        .build()?;
    Ok(())
}

/// Centers the calling window on its screen.
#[tauri::command]
pub fn center_window(window: tauri::WebviewWindow) -> Result<(), CmdError> {
    window
        .center()
        .map_err(|e| CmdError::new("io", e.to_string()))
}

/// Lets the green title-bar button (and Window ▸ Enter Full Screen) put the window in full screen, although the window
/// is not natively resizable (the UI resizes it from its visible border).
///
/// macOS shows a non-resizable window centered on black in full screen, so the resizable mask is added when the window
/// is about to enter full screen and removed once it has left it. That is done here, from the window's notifications,
/// so every way in behaves the same. The UI is told through the `fullscreen-changed` event (payload: a bool).
pub fn enable_full_screen(w: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            use objc2_app_kit::{NSWindow, NSWindowButton, NSWindowCollectionBehavior};
            let Ok(ptr) = w2.ns_window() else { return };
            // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
            let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
            ns.setCollectionBehavior(
                ns.collectionBehavior() | NSWindowCollectionBehavior::FullScreenPrimary,
            );
            if let Some(b) = ns.standardWindowButton(NSWindowButton::ZoomButton) {
                b.setEnabled(true);
            }
            observe_full_screen(ns, w2.app_handle().clone(), w2.label().to_owned());
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = w;
}

/// Adds or removes the resizable mask of `ns`, keeping the keyboard focus where it was.
#[cfg(target_os = "macos")]
fn set_resizable_mask(ns: &objc2_app_kit::NSWindow, resizable: bool) {
    use objc2_app_kit::NSWindowStyleMask;
    let mask = ns.styleMask();
    if mask.contains(NSWindowStyleMask::Resizable) == resizable {
        return;
    }
    let focus = ns.firstResponder();
    ns.setStyleMask(if resizable {
        mask | NSWindowStyleMask::Resizable
    } else {
        mask & !NSWindowStyleMask::Resizable
    });
    // changing the mask drops the key view
    if let Some(f) = focus {
        ns.makeFirstResponder(Some(&f));
    }
}

/// Observes the full-screen notifications of `ns` (see `enable_full_screen`). Runs on the main thread.
#[cfg(target_os = "macos")]
fn observe_full_screen(ns: &objc2_app_kit::NSWindow, app: AppHandle, label: String) {
    use block2::RcBlock;
    use objc2_app_kit::{
        NSWindow, NSWindowDidExitFullScreenNotification, NSWindowWillEnterFullScreenNotification,
    };
    use objc2_foundation::{NSNotification, NSNotificationCenter};
    use std::ptr::NonNull;

    let center = NSNotificationCenter::defaultCenter();
    remove_observers(&label);
    let make = |entering: bool| {
        let app = app.clone();
        let label = label.clone();
        RcBlock::new(move |note: NonNull<NSNotification>| {
            // SAFETY: the notification is alive for the call; its object is the window that posted it.
            let Some(obj) = (unsafe { note.as_ref() }).object() else {
                return;
            };
            let Ok(win) = obj.downcast::<NSWindow>() else {
                return;
            };
            set_resizable_mask(&win, entering);
            let _ = app.emit_to(label.as_str(), "fullscreen-changed", entering);
        })
    };
    // SAFETY: the blocks only touch the window on the main thread (queue `None` = the posting thread, which is the
    // main one for window notifications) and own everything they capture. The center keeps the returned observers.
    unsafe {
        let enter = center.addObserverForName_object_queue_usingBlock(
            Some(NSWindowWillEnterFullScreenNotification),
            Some(ns),
            None,
            &make(true),
        );
        let exit = center.addObserverForName_object_queue_usingBlock(
            Some(NSWindowDidExitFullScreenNotification),
            Some(ns),
            None,
            &make(false),
        );
        OBSERVERS.with(|o| o.borrow_mut().insert(label, vec![enter, exit]));
    }
}

#[cfg(target_os = "macos")]
type Observer =
    objc2::rc::Retained<objc2::runtime::ProtocolObject<dyn objc2_foundation::NSObjectProtocol>>;

#[cfg(target_os = "macos")]
thread_local! {
    /// The full-screen observers of each window, by label. Main thread only (the center holds them until removed).
    static OBSERVERS: std::cell::RefCell<std::collections::HashMap<String, Vec<Observer>>> =
        std::cell::RefCell::new(std::collections::HashMap::new());
}

#[cfg(target_os = "macos")]
fn remove_observers(label: &str) {
    let center = objc2_foundation::NSNotificationCenter::defaultCenter();
    if let Some(list) = OBSERVERS.with(|o| o.borrow_mut().remove(label)) {
        for obs in list {
            // SAFETY: `obs` was returned by `addObserverForName...` on this center.
            unsafe { center.removeObserver(obs.as_ref()) };
        }
    }
}

/// Removes the full-screen observers of a window that has closed (they would otherwise stay in the center).
fn forget_full_screen(app: &AppHandle, label: &str) {
    #[cfg(target_os = "macos")]
    {
        let label = label.to_owned();
        let _ = app.run_on_main_thread(move || remove_observers(&label));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, label);
}
