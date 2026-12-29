//! Screen capture and clipboard paste commands. Owner: capture agent.
//! Contract: `docs/p0-completion.md`, sections "sc-capture" and "Commands: capture".

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sc_capture::{Capabilities, CaptureError, CaptureMode, Permission};
use sc_engine::{ImageSummary, Raster};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::commands::{ImageLayerData, Shared, blocking, png_layer};
use crate::error::CmdError;
use crate::record::{Countdown, Picked, Picking, RegionPick};

/// Time for the hidden window to leave the screen before capturing.
const HIDE_DELAY: Duration = Duration::from_millis(250);

/// Longest wait of a timed capture.
const MAX_DELAY_SECS: u32 = 60;
/// How often a timed capture's wait checks for a cancel.
const DELAY_POLL: Duration = Duration::from_millis(50);

/// Waits `delay` unless the capture is canceled first, calling `tick` meanwhile; true when the time ran out.
fn wait_unless_cancelled(delay: Duration, cancel: &AtomicBool, mut tick: impl FnMut()) -> bool {
    let end = Instant::now() + delay;
    while Instant::now() < end {
        if cancel.load(Ordering::SeqCst) {
            return false;
        }
        tick();
        std::thread::sleep(DELAY_POLL.min(end.saturating_duration_since(Instant::now())));
    }
    true
}

/// Waits for the end of a timed capture's countdown and takes it off the screen; an error when it was canceled.
/// `area`: where the picked area is now, for its outline (`None`: it stays where it is).
fn run_countdown(
    mut countdown: Countdown,
    delay: Duration,
    cancel: &AtomicBool,
    area: impl Fn() -> Option<sc_capture::record::Rect>,
) -> Result<(), CmdError> {
    let elapsed = wait_unless_cancelled(delay, cancel, || {
        if let Some(area) = area() {
            countdown.follow(area);
        }
    });
    drop(countdown);
    if !elapsed {
        return Err(capture_error(CaptureError::Cancelled));
    }
    std::thread::sleep(HIDE_DELAY);
    Ok(())
}

/// One capture at a time; `cancel` is shared with the capture thread.
#[derive(Default)]
pub struct CaptureState {
    busy: AtomicBool,
    cancel: Arc<AtomicBool>,
    /// The area of the last region capture, offered again by the next one while the app runs.
    last_region: Mutex<Option<RegionPick>>,
}

/// Clears the busy flag when dropped, whatever path the command takes.
struct BusyGuard<'a>(&'a AtomicBool);

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Called once from `lib.rs` setup.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(CaptureState::default());
    Ok(())
}

pub(crate) fn capture_error(e: CaptureError) -> CmdError {
    let message = e.to_string();
    match e {
        CaptureError::PermissionDenied => CmdError::new("permission_denied", message),
        CaptureError::Unavailable(_) => CmdError::new("unavailable", message),
        CaptureError::Cancelled => CmdError::new("cancelled", message),
        CaptureError::ResizeDenied => CmdError::new("resize_denied", message),
        CaptureError::Blocked => CmdError::new("blocked", message),
        CaptureError::Failed(_) => CmdError::new("io", message),
    }
}

#[tauri::command]
pub fn capture_capabilities() -> Capabilities {
    sc_capture::capabilities()
}

/// What is missing for screenshots on this machine (Linux: the desktop's screenshot tool), and how to install it.
#[tauri::command]
pub fn capture_setup() -> sc_capture::record::Setup {
    sc_capture::capture_setup()
}

#[tauri::command]
pub fn capture_permission() -> Permission {
    sc_capture::permission()
}

#[tauri::command]
pub fn request_capture_permission() -> Permission {
    sc_capture::request_permission()
}

#[tauri::command]
pub fn open_capture_settings() -> Result<(), CmdError> {
    sc_capture::open_permission_settings().map_err(capture_error)
}

/// Registers RGBA pixels as a derived document.
fn register(
    state: &crate::state::AppState,
    img: sc_capture::RgbaImage,
    prefix: &str,
) -> Result<ImageSummary, CmdError> {
    let (width, height) = img.dimensions();
    let name = format!("{prefix} {}", sc_capture::local_timestamp());
    Ok(state.store.insert_derived(
        Raster {
            width,
            height,
            pixels: img.into_raw(),
        },
        &name,
    )?)
}

/// A screenshot.
#[derive(Debug, Clone, Serialize)]
pub struct ScreenCapture {
    summary: ImageSummary,
    /// What the picture lacks: a window whose app blocks screenshots (macOS, Windows).
    blocked: Option<Blocked>,
}

/// The window that blocks screenshots: the one captured, or one in the captured area.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Blocked {
    Window,
    Area,
}

/// What `mode` asks for, picked on the app's own overlays; `Ok(None)`: dismissed. A region offers the last one again.
/// `delay` (zero: none): a countdown between the pick and the picture, to open a menu or show a tooltip there.
async fn capture_picked(
    picking: Picking,
    mode: CaptureMode,
    delay: Duration,
    window: &WebviewWindow,
    state: &Arc<crate::state::AppState>,
    capture: &CaptureState,
) -> Result<Option<ScreenCapture>, CmdError> {
    if sc_capture::permission() == Permission::Denied {
        return Err(capture_error(CaptureError::PermissionDenied));
    }
    let cancel = capture.cancel.clone();
    let last = capture.last_region.lock().ok().and_then(|l| *l);
    let picked = picking.pick(window, mode, last, false, &cancel).await?;
    if cancel.load(Ordering::SeqCst) {
        return Err(capture_error(CaptureError::Cancelled));
    }
    let Some(picked) = picked else {
        return Ok(None);
    };
    let countdown = (!delay.is_zero()).then(|| {
        let area = match picked {
            Picked::Region(r) => r.units(),
            Picked::Screen(rect) | Picked::Window { rect, .. } => rect,
        };
        crate::record::open_countdown(window, Some(area), delay, cancel.clone())
    });
    let state = state.clone();
    let app = window.app_handle().clone();
    let shot = blocking(move || {
        let timed = countdown.is_some();
        if let Some(countdown) = countdown {
            run_countdown(countdown, delay, &cancel, || match picked {
                Picked::Window { id, rect } => Some(window_rect_now(&app, id, rect)),
                _ => None,
            })?;
        }
        let img = match picked {
            Picked::Region(r) => sc_capture::capture_rect(r.units(), &cancel),
            Picked::Screen(r) => sc_capture::capture_rect(r, &cancel),
            // that part of the screen, not the window alone: its menus and tooltips are windows of their own
            Picked::Window { id, rect } if timed => {
                sc_capture::capture_rect(window_rect_now(&app, id, rect), &cancel)
            }
            Picked::Window { id, rect } => sc_capture::capture_window(id, rect, &cancel),
        }
        .map_err(capture_error)?;
        crate::shutter::play(&app);
        let blocked = match picked {
            Picked::Region(r) => sc_capture::blocked::in_rect(r.units()).then_some(Blocked::Area),
            Picked::Screen(r) => sc_capture::blocked::in_rect(r).then_some(Blocked::Area),
            // macOS gives no picture of such a window alone (`CaptureError::Blocked`): nothing to look up
            Picked::Window { .. } if cfg!(target_os = "macos") && !timed => None,
            Picked::Window { id, .. } => sc_capture::blocked::window(id).then_some(Blocked::Window),
        };
        let summary = register(&state, img, "Screenshot")?;
        Ok(ScreenCapture { summary, blocked })
    })
    .await?;
    if let Picked::Region(r) = picked
        && let Ok(mut l) = capture.last_region.lock()
    {
        *l = Some(r);
    }
    Ok(Some(shot))
}

/// Where the picked window `id` is during or after a countdown (it can move meanwhile), cut to its screen; where it was picked
/// (`picked`) when it is not listed any more. Not on the main thread.
fn window_rect_now(
    app: &tauri::AppHandle,
    id: u64,
    picked: sc_capture::record::Rect,
) -> sc_capture::record::Rect {
    sc_capture::window_list::list_with_own()
        .into_iter()
        .find(|w| w.id == id)
        .and_then(|w| crate::record::on_one_screen(app, w.rect))
        .unwrap_or(picked)
}

/// Whether `mode` is picked on the app's own overlays. Not when the user prefers the system's tool (`system`). A single
/// screen needs no pick.
fn picks_in_app(mode: CaptureMode, system: bool, screens: usize) -> bool {
    !system
        && match mode {
            CaptureMode::Region => true,
            CaptureMode::Window => sc_capture::window_list::available(),
            CaptureMode::Screen => screens > 1,
        }
        && sc_capture::picks_in_app()
}

/// Captures and registers the pixels as a derived document. `Ok(None)`: the user dismissed the picker.
/// A region, a window or one of several screens is picked on the app's own overlays where they can be used
/// ([`picks_in_app`]), unless `system_picker` asks for the system's tool.
/// `delay` (seconds, timed capture): a countdown before the picture, after the pick on the app's overlays; the system's
/// tool picks and captures at once, so it comes after the countdown. Escape or `cancel_capture` stops it.
#[tauri::command]
pub async fn capture_screen(
    window: WebviewWindow,
    state: Shared<'_>,
    capture: tauri::State<'_, CaptureState>,
    mode: CaptureMode,
    hide_window: bool,
    delay: Option<u32>,
    system_picker: Option<bool>,
) -> Result<Option<ScreenCapture>, CmdError> {
    if capture.busy.swap(true, Ordering::SeqCst) {
        return Err(CmdError::new("busy", "a capture is already in progress"));
    }
    let _busy = BusyGuard(&capture.busy);
    capture.cancel.store(false, Ordering::SeqCst);
    let cancel = capture.cancel.clone();
    let state = state.inner().clone();
    // a window that was not on screen (a capture from the menu icon) comes back only with a picture
    let minimized = window.is_minimized().unwrap_or(false);
    let was_shown = window.is_visible().unwrap_or(true) && !minimized;
    if hide_window {
        let _ = window.hide();
    }
    let delay = Duration::from_secs(delay.unwrap_or(0).min(MAX_DELAY_SECS).into());
    let screens = window.available_monitors().map_or(1, |m| m.len());
    let hidden = hide_window.then(|| window.label());
    let picking = picks_in_app(mode, system_picker.unwrap_or(false), screens)
        .then(|| Picking::begin(window.app_handle(), hidden))
        .flatten();
    let on_overlays = picking.is_some();
    let result = if let Some(picking) = picking {
        capture_picked(picking, mode, delay, &window, &state, &capture).await
    } else {
        let countdown = (!delay.is_zero())
            .then(|| crate::record::open_countdown(&window, None, delay, cancel.clone()));
        let app = window.app_handle().clone();
        blocking(move || {
            if let Some(countdown) = countdown {
                run_countdown(countdown, delay, &cancel, || None)?;
            } else if hide_window {
                std::thread::sleep(HIDE_DELAY);
            }
            match sc_capture::capture(mode, &cancel).map_err(capture_error)? {
                Some(img) => {
                    crate::shutter::play(&app);
                    // the system's tool does not say which area it took
                    let blocked = (mode == CaptureMode::Screen && sc_capture::blocked::on_screen())
                        .then_some(Blocked::Area);
                    let summary = register(&state, img, "Screenshot")?;
                    Ok(Some(ScreenCapture { summary, blocked }))
                }
                None => Ok(None),
            }
        })
        .await
    };
    let captured = matches!(result, Ok(Some(_)));
    if captured && (hide_window || on_overlays) {
        // a window that stayed on screen too: with Enter (the last area again) nothing else brings it forward
        crate::windows::reveal_after_capture(&window);
    } else if hide_window && was_shown {
        crate::windows::reveal(&window);
    } else if hide_window && minimized {
        let _ = window.show();
        let _ = window.minimize();
    }
    result
}

/// A scrolling capture.
#[derive(Debug, Clone, Serialize)]
pub struct ScrollCapture {
    summary: ImageSummary,
    /// False when the picture reached its tallest size before the end.
    complete: bool,
}

/// Scrolling capture: the user drags the area that scrolls on the region overlays, then the app scrolls
/// it to its end and grabs it (`crate::scroll`; the user can take over, and Done in the panel ends it). The tall picture
/// becomes a derived document. `Ok(None)`: the picker was dismissed or the capture canceled (Cancel or Esc).
#[tauri::command]
pub async fn capture_scrolling(
    app: AppHandle,
    window: WebviewWindow,
    state: Shared<'_>,
    capture: tauri::State<'_, CaptureState>,
    hide_window: bool,
) -> Result<Option<ScrollCapture>, CmdError> {
    if !sc_capture::scroll::available() {
        return Err(CmdError::new(
            "unavailable",
            "scrolling capture is not available here",
        ));
    }
    if sc_capture::permission() == Permission::Denied {
        return Err(capture_error(CaptureError::PermissionDenied));
    }
    if capture.busy.swap(true, Ordering::SeqCst) {
        return Err(CmdError::new("busy", "a capture is already in progress"));
    }
    let _busy = BusyGuard(&capture.busy);
    capture.cancel.store(false, Ordering::SeqCst);
    let cancel = capture.cancel.clone();
    let state = state.inner().clone();
    if hide_window {
        let _ = window.hide();
    }
    let result = async {
        // held until the end: no recording starts meanwhile, and (macOS) the panel shows over an app in full screen
        let hidden = hide_window.then(|| window.label());
        let picking = Picking::begin(&app, hidden)
            .ok_or_else(|| CmdError::new("busy", "a recording is in progress"))?;
        let picked = picking
            .pick(&window, CaptureMode::Region, None, true, &cancel)
            .await?;
        let Some(Picked::Region(area)) = picked else {
            return Ok(None);
        };
        let Some(shot) = crate::scroll::run(&app, area.units(), cancel).await? else {
            return Ok(None);
        };
        crate::shutter::play(&app);
        let complete = shot.complete;
        let summary = blocking(move || register(&state, shot.image, "Scrolling capture")).await?;
        Ok(Some(ScrollCapture { summary, complete }))
    }
    .await;
    if hide_window {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

/// A window that "Capture sized window" offers.
#[derive(Debug, Clone, Serialize)]
pub struct SizableWindow {
    id: u64,
    title: String,
}

/// The name shown for a window: "App — Title", or whichever of the two is known.
pub(crate) fn window_title(app: &str, title: &str) -> String {
    if app.is_empty() || title.starts_with(app) {
        title.to_string()
    } else if title.is_empty() {
        app.to_string()
    } else {
        format!("{app} — {title}")
    }
}

/// The windows on screen, front to back, for "Capture sized window": the other apps' windows and this app's
/// other workspace windows (not the calling one).
#[tauri::command]
pub async fn sizable_windows(window: WebviewWindow) -> Result<Vec<SizableWindow>, CmdError> {
    if !sc_capture::sized::available() {
        return Err(CmdError::new(
            "unavailable",
            "windows cannot be resized here",
        ));
    }
    // the windows that cannot be resized are left out (macOS: the title bar of an app in full screen)
    let list = blocking(move || {
        let mut list = offered_windows(&window);
        sc_capture::sized::retain_resizable(&mut list);
        Ok(list)
    })
    .await?;
    Ok(list
        .into_iter()
        .map(|w| SizableWindow {
            id: w.id,
            title: window_title(&w.app, &w.title),
        })
        .filter(|w| !w.title.is_empty())
        .collect())
}

/// A capture at an asked size.
#[derive(Debug, Clone, Serialize)]
pub struct SizedCapture {
    summary: ImageSummary,
    /// False when the app kept its window at another size: the image is the window as the app sized it.
    exact: bool,
    /// The window's app blocks screenshots (Windows; macOS gives `CaptureError::Blocked`): the picture lacks it.
    blocked: bool,
}

/// "Capture sized window": the window `id` of [`sizable_windows`], or without one the window the user clicks on the
/// region overlays, is resized so its capture is `width` x `height` pixels, captured, and the pixels become a derived
/// document. `Ok(None)`: the picker was dismissed. `restore`: the window gets its size back after. This window steps aside while it runs where the capture is taken from the
/// screen (Windows, Linux), or when `hide_window` asks for it.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn capture_window_at_size(
    window: WebviewWindow,
    state: Shared<'_>,
    capture: tauri::State<'_, CaptureState>,
    id: Option<u64>,
    width: u32,
    height: u32,
    restore: bool,
    hide_window: bool,
) -> Result<Option<SizedCapture>, CmdError> {
    if !sc_capture::sized::available() {
        return Err(CmdError::new(
            "unavailable",
            "windows cannot be resized here",
        ));
    }
    if sc_capture::permission() == Permission::Denied {
        return Err(capture_error(CaptureError::PermissionDenied));
    }
    if capture.busy.swap(true, Ordering::SeqCst) {
        return Err(CmdError::new("busy", "a capture is already in progress"));
    }
    let _busy = BusyGuard(&capture.busy);
    capture.cancel.store(false, Ordering::SeqCst);
    let cancel = capture.cancel.clone();
    let state = state.inner().clone();
    let app = window.app_handle().clone();
    // a window chosen by name is looked up while this app is still in front: Linux knows the asking window by that,
    // and Windows lets only the app in front give the focus away
    let listed = match id {
        Some(id) => {
            let target = listed_window(&window, id).await?;
            if target.pid != std::process::id() && !sc_capture::sized::allowed() {
                return Err(capture_error(CaptureError::ResizeDenied));
            }
            sc_capture::sized::bring_to_front(&target);
            Some(target)
        }
        None => None,
    };
    let hide = hide_window || !cfg!(target_os = "macos");
    if hide {
        let _ = window.hide();
    }
    let result = async {
        let hidden = hide.then(|| window.label().to_owned());
        // held until the end: no recording starts meanwhile
        let picking = Picking::begin(&app, hidden.as_deref())
            .ok_or_else(|| CmdError::new("busy", "a recording is in progress"))?;
        let target = match listed {
            Some(target) => {
                if hide {
                    blocking(|| {
                        std::thread::sleep(HIDE_DELAY);
                        Ok(())
                    })
                    .await?;
                }
                target
            }
            None => {
                let size = (width, height);
                let Some(id) = picking.pick_sized(&window, size, &cancel).await? else {
                    return Ok(None);
                };
                let target = window_on_screen(&app, hidden, id).await?;
                // right after the click on the overlay, for the same reason
                sc_capture::sized::bring_to_front(&target);
                target
            }
        };
        blocking(move || {
            let own = own_resizer(&app, &target);
            if own.is_none() && !sc_capture::sized::allowed() {
                return Err(capture_error(CaptureError::ResizeDenied));
            }
            let shot = match own {
                Some(w) => {
                    sc_capture::sized::capture_with(&target, width, height, restore, &OwnResizer(w))
                }
                None => sc_capture::sized::capture(&target, width, height, restore),
            }
            .map_err(capture_error)?;
            crate::shutter::play(&app);
            let summary = register(&state, shot.image, "Screenshot")?;
            Ok(Some(SizedCapture {
                summary,
                exact: shot.exact,
                blocked: cfg!(windows) && sc_capture::blocked::window(target.id),
            }))
        })
        .await
    }
    .await;
    if hide {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

/// The window `id` of [`recordable_windows`], as it is now.
pub(crate) async fn window_on_screen(
    app: &tauri::AppHandle,
    hidden: Option<String>,
    id: u64,
) -> Result<sc_capture::window_list::WindowInfo, CmdError> {
    let app = app.clone();
    blocking(move || with_id(recordable_windows(&app, hidden.as_deref()), id)).await
}

/// The window `id` of [`sizable_windows`], as it is now. `me`: the window asking, still on screen.
pub(crate) async fn listed_window(
    me: &WebviewWindow,
    id: u64,
) -> Result<sc_capture::window_list::WindowInfo, CmdError> {
    let me = me.clone();
    blocking(move || with_id(offered_windows(&me), id)).await
}

fn with_id(
    list: Vec<sc_capture::window_list::WindowInfo>,
    id: u64,
) -> Result<sc_capture::window_list::WindowInfo, CmdError> {
    list.into_iter()
        .find(|w| w.id == id)
        .ok_or_else(|| CmdError::new("not_found", "the window is no longer on screen"))
}

/// The windows the list of a sized capture or recording offers: the other apps' windows, and this app's workspace windows but
/// `me` (the one asking) and the recording overlays and bars. Not on the main thread (it waits for it on macOS).
fn offered_windows(me: &WebviewWindow) -> Vec<sc_capture::window_list::WindowInfo> {
    let all = sc_capture::window_list::list_with_own();
    #[cfg(any(target_os = "macos", windows))]
    let keep_own = {
        let ids: Vec<u64> = other_workspaces(me).filter_map(|w| native_id(&w)).collect();
        move |id: u64| ids.contains(&id)
    };
    // the windows' X11 ids are not known here: all but the one in front (the one asking)
    #[cfg(not(any(target_os = "macos", windows)))]
    let keep_own = {
        let _ = me;
        let active = active_window();
        move |id: u64| Some(id) != active
    };
    keep_offered(all, std::process::id(), keep_own)
}

/// The windows the window picker offers: the other apps' windows (another SkitchCraft running included) and this
/// app's workspace windows on screen, not the recording overlays and bars, nor `hidden` (the label of the window
/// that started the capture or the recording, when "Hide this window while capturing" hides it: it may still be on
/// screen while it hides). Linux: this app's windows are left out (their X11 ids are not known here). Not on the main
/// thread.
pub(crate) fn recordable_windows(
    app: &tauri::AppHandle,
    hidden: Option<&str>,
) -> Vec<sc_capture::window_list::WindowInfo> {
    let all = sc_capture::window_list::list_with_own();
    #[cfg(any(target_os = "macos", windows))]
    let keep_own = {
        let ids: Vec<u64> = workspaces(app)
            .filter(|w| Some(w.label()) != hidden)
            .filter_map(|w| native_id(&w))
            .collect();
        move |id: u64| ids.contains(&id)
    };
    #[cfg(not(any(target_os = "macos", windows)))]
    let keep_own = {
        let _ = (app, hidden);
        |_: u64| false
    };
    keep_offered(all, std::process::id(), keep_own)
}

/// `all` without this process's (`pid`) windows that `keep_own` turns down.
fn keep_offered(
    all: Vec<sc_capture::window_list::WindowInfo>,
    pid: u32,
    keep_own: impl Fn(u64) -> bool,
) -> Vec<sc_capture::window_list::WindowInfo> {
    all.into_iter()
        .filter(|w| w.pid != pid || keep_own(w.id))
        .collect()
}

#[cfg(target_os = "linux")]
fn active_window() -> Option<u64> {
    sc_capture::window_list::active()
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
fn active_window() -> Option<u64> {
    None
}

/// This app's workspace windows but `me`.
#[cfg(any(target_os = "macos", windows))]
fn other_workspaces(me: &WebviewWindow) -> impl Iterator<Item = WebviewWindow> + use<> {
    let label = me.label().to_owned();
    workspaces(me.app_handle()).filter(move |w| w.label() != label)
}

/// This app's workspace windows (not the recording overlays and bars).
#[cfg(any(target_os = "macos", windows))]
fn workspaces(app: &tauri::AppHandle) -> impl Iterator<Item = WebviewWindow> + use<> {
    app.webview_windows()
        .into_values()
        .filter(|w| !crate::record::is_helper(w.label()))
}

/// The system's id of a window of this app, as [`sc_capture::window_list`] gives it.
#[cfg(any(target_os = "macos", windows))]
fn native_id(w: &WebviewWindow) -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        let w2 = w.clone();
        w.run_on_main_thread(move || {
            let n = w2.ns_window().ok().filter(|p| !p.is_null()).map(|p| {
                // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
                let ns: &objc2_app_kit::NSWindow =
                    unsafe { &*(p as *const objc2_app_kit::NSWindow) };
                ns.windowNumber()
            });
            let _ = tx.send(n);
        })
        .ok()?;
        let n = rx.recv_timeout(Duration::from_secs(2)).ok().flatten()?;
        u64::try_from(n).ok()
    }
    #[cfg(windows)]
    {
        w.hwnd().ok().map(|h| h.0 as usize as u64)
    }
}

/// macOS: the workspace window of this app that `target` is, which the app resizes itself (the Accessibility API
/// cannot resize it: it is not natively resizable). `None` for another app's window, and elsewhere, where the
/// system resizes this app's windows like any other.
pub(crate) fn own_resizer(
    app: &tauri::AppHandle,
    target: &sc_capture::window_list::WindowInfo,
) -> Option<WebviewWindow> {
    #[cfg(target_os = "macos")]
    {
        if target.pid != std::process::id() {
            return None;
        }
        workspaces(app).find(|w| native_id(w) == Some(target.id))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, target);
        None
    }
}

/// Resizes one of this app's own windows (macOS: the Accessibility API would wait for the main thread, which waits
/// for the capture).
pub(crate) struct OwnResizer(pub(crate) WebviewWindow);

impl sc_capture::sized::Resizer for OwnResizer {
    fn set_size(
        &self,
        _: &sc_capture::window_list::WindowInfo,
        w: f64,
        h: f64,
    ) -> Result<(), CaptureError> {
        self.0
            .set_size(tauri::LogicalSize::new(w, h))
            .map_err(|e| CaptureError::Failed(format!("cannot resize the window: {e}")))
    }
    fn full_screen(&self, _: &sc_capture::window_list::WindowInfo) -> bool {
        self.0.is_fullscreen().unwrap_or(false)
    }
    fn set_full_screen(
        &self,
        _: &sc_capture::window_list::WindowInfo,
        on: bool,
    ) -> Result<(), CaptureError> {
        self.0
            .set_fullscreen(on)
            .map_err(|e| CaptureError::Failed(format!("cannot change full screen: {e}")))
    }
    fn set_position(
        &self,
        _: &sc_capture::window_list::WindowInfo,
        x: f64,
        y: f64,
    ) -> Result<(), CaptureError> {
        self.0
            .set_position(tauri::LogicalPosition::new(x, y))
            .map_err(|e| CaptureError::Failed(format!("cannot move the window: {e}")))
    }
}

/// macOS: asks for Accessibility access (needed to resize other apps' windows) and opens its settings page.
#[tauri::command]
pub fn request_resize_access() -> Result<(), CmdError> {
    sc_capture::sized::request_access().map_err(capture_error)
}

/// A rectangle in physical pixels: x, y, width, height.
type PxRect = (i32, i32, u32, u32);

/// The part of a display capture (`image`: its pixel size) covered by the window, given the display's and the
/// window's rectangles on screen. `None` when the capture does not look like that display (another display was
/// captured) or the window is not on it: the whole capture is kept.
fn window_crop(image: (u32, u32), display: PxRect, window: PxRect) -> Option<(u32, u32, u32, u32)> {
    let (dw, dh) = (f64::from(display.2), f64::from(display.3));
    if dw < 1.0 || dh < 1.0 || image.0 == 0 || image.1 == 0 {
        return None;
    }
    let (sx, sy) = (f64::from(image.0) / dw, f64::from(image.1) / dh);
    if (sx - sy).abs() > 0.02 * sx || !(0.25..=4.0).contains(&sx) {
        return None;
    }
    let span = |start: i32, len: u32, origin: i32, scale: f64, max: u32| {
        let a = (f64::from(start - origin) * scale)
            .round()
            .clamp(0.0, f64::from(max));
        let b = (f64::from(start - origin) + f64::from(len)) * scale;
        let b = b.round().clamp(0.0, f64::from(max));
        (a as u32, b as u32)
    };
    let (x0, x1) = span(window.0, window.2, display.0, sx, image.0);
    let (y0, y1) = span(window.1, window.3, display.1, sy, image.1);
    (x1 - x0 >= 16 && y1 - y0 >= 16).then_some((x0, y0, x1 - x0, y1 - y0))
}

/// Captures this window as it is on screen (for a bug report) and registers it as a derived document. The display
/// under the window is captured, then cropped to the window; where window positions are unknown (Wayland) the
/// whole display is kept.
#[tauri::command]
pub async fn capture_app_window(
    window: WebviewWindow,
    state: Shared<'_>,
    capture: tauri::State<'_, CaptureState>,
) -> Result<Option<ImageSummary>, CmdError> {
    if capture.busy.swap(true, Ordering::SeqCst) {
        return Err(CmdError::new("busy", "a capture is already in progress"));
    }
    let _busy = BusyGuard(&capture.busy);
    capture.cancel.store(false, Ordering::SeqCst);
    let cancel = capture.cancel.clone();
    let state = state.inner().clone();
    let display = window.current_monitor().ok().flatten().map(|m| {
        let (p, s) = (m.position(), m.size());
        (p.x, p.y, s.width, s.height)
    });
    let rect = match (window.inner_position(), window.inner_size()) {
        (Ok(p), Ok(s)) if sc_capture::window_positions_known() => {
            Some((p.x, p.y, s.width, s.height))
        }
        _ => None,
    };
    blocking(move || {
        let Some(mut img) =
            sc_capture::capture(CaptureMode::Screen, &cancel).map_err(capture_error)?
        else {
            return Ok(None);
        };
        if let (Some(display), Some(rect)) = (display, rect)
            && let Some((x, y, w, h)) = window_crop(img.dimensions(), display, rect)
        {
            img = image::imageops::crop_imm(&img, x, y, w, h).to_image();
        }
        register(&state, img, "Bug report").map(Some)
    })
    .await
}

#[tauri::command]
pub fn cancel_capture(capture: tauri::State<'_, CaptureState>) {
    capture.cancel.store(true, Ordering::SeqCst);
}

/// The clipboard image as a new derived document; `Ok(None)` when the clipboard holds no image.
#[tauri::command]
pub async fn paste_image(state: Shared<'_>) -> Result<Option<ImageSummary>, CmdError> {
    let state = state.inner().clone();
    blocking(
        move || match sc_capture::clipboard_image().map_err(capture_error)? {
            Some(img) => register(&state, img, "Pasted image").map(Some),
            None => Ok(None),
        },
    )
    .await
}

/// The clipboard image as PNG data for an image annotation; `Ok(None)` when the clipboard holds no image.
#[tauri::command]
pub async fn clipboard_image_layer() -> Result<Option<ImageLayerData>, CmdError> {
    blocking(
        move || match sc_capture::clipboard_image().map_err(capture_error)? {
            Some(img) => {
                let (width, height) = img.dimensions();
                png_layer(&Raster {
                    width,
                    height,
                    pixels: img.into_raw(),
                })
                .map(Some)
            }
            None => Ok(None),
        },
    )
    .await
}

/// The files on the clipboard (a file copied in the Finder or Explorer), as paths; empty when it holds none.
#[tauri::command]
pub async fn clipboard_files() -> Result<Vec<String>, CmdError> {
    blocking(move || {
        Ok(sc_capture::clipboard_files()
            .map_err(capture_error)?
            .into_iter()
            .filter_map(|p| p.to_str().map(str::to_owned))
            .collect())
    })
    .await
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_setting_keeps_the_systems_picker() {
        use sc_capture::CaptureMode::{Region, Screen, Window};
        for mode in [Region, Window, Screen] {
            assert!(!super::picks_in_app(mode, true, 2));
        }
        // the only screen needs no pick
        assert!(!super::picks_in_app(Screen, false, 1));
    }

    #[test]
    fn own_windows_are_offered_when_kept() {
        use sc_capture::record::Rect;
        use sc_capture::window_list::WindowInfo;
        let win = |id, pid| WindowInfo {
            rect: Rect {
                x: 0.0,
                y: 0.0,
                w: 800.0,
                h: 600.0,
            },
            app: String::new(),
            title: format!("{id}"),
            id,
            pid,
            blocked: false,
        };
        let all = vec![win(1, 10), win(2, 99), win(3, 99), win(4, 0)];
        let ids: Vec<u64> = super::keep_offered(all, 99, |id| id == 3)
            .iter()
            .map(|w| w.id)
            .collect();
        assert_eq!(ids, vec![1, 3, 4]);
    }

    use super::{window_crop, window_title};

    #[test]
    fn window_titles_name_the_app_once() {
        assert_eq!(window_title("Safari", "Start"), "Safari — Start");
        assert_eq!(window_title("Safari", ""), "Safari");
        assert_eq!(window_title("", "Notes"), "Notes");
        assert_eq!(window_title("Code", "Code — main.rs"), "Code — main.rs");
    }

    #[test]
    fn crops_the_window_on_its_display() {
        // a 2x display at (1440, 0) in physical pixels; the window inside it
        let display = (1440, 0, 2880, 1800);
        assert_eq!(
            window_crop((2880, 1800), display, (1640, 100, 1200, 800)),
            Some((200, 100, 1200, 800))
        );
    }

    #[test]
    fn clamps_a_window_partly_off_the_display() {
        assert_eq!(
            window_crop((1000, 800), (0, 0, 1000, 800), (-100, 700, 400, 300)),
            Some((0, 700, 300, 100))
        );
    }

    #[test]
    fn scales_when_the_capture_is_smaller() {
        assert_eq!(
            window_crop((1000, 500), (0, 0, 2000, 1000), (200, 100, 1000, 600)),
            Some((100, 50, 500, 300))
        );
    }

    #[test]
    fn keeps_everything_when_the_capture_is_another_display() {
        // a 16:10 window display, a 16:9 capture
        assert_eq!(
            window_crop((1920, 1080), (0, 0, 2880, 1800), (0, 0, 800, 600)),
            None
        );
        // the window is not on the display
        assert_eq!(
            window_crop((1000, 800), (0, 0, 1000, 800), (2000, 0, 400, 300)),
            None
        );
        assert_eq!(
            window_crop((0, 0), (0, 0, 1000, 800), (0, 0, 400, 300)),
            None
        );
    }
}
