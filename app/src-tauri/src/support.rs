//! Beta support: the log file, crash reports, diagnostics for bug reports, and in-app updates.
//!
//! Nothing here sends data on its own. The log and the crash report stay on disk; the UI shows them to the person,
//! who decides to copy or send them. The update check only asks the update server for its manifest.

use std::path::{Path, PathBuf};
#[cfg(feature = "updater")]
use std::sync::Mutex;
use std::sync::OnceLock;
use std::time::Duration;

#[cfg(feature = "updater")]
use serde::Serialize;
#[cfg(feature = "updater")]
use tauri::Emitter;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};
#[cfg(feature = "updater")]
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::error::CmdError;

/// Base name of the log file, in the app's log folder (`skitchcraft.log`).
const LOG_NAME: &str = "skitchcraft";
/// The previous file is kept as `skitchcraft_<date>.log`; only one is kept.
const LOG_MAX_BYTES: u128 = 2 * 1024 * 1024;
/// Written by the panic hook, read (and removed) by the next run.
const CRASH_FILE: &str = "last-crash.txt";
/// Lines of the log added to diagnostics.
const LOG_TAIL_LINES: usize = 80;
/// Longest UI error message kept in the log.
const UI_MESSAGE_MAX: usize = 4000;

static LOG_DIR: OnceLock<PathBuf> = OnceLock::new();

/// The log plugin: the app's log folder (rotated, one old file kept) and stdout.
pub fn log_plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::LogDir {
            file_name: Some(LOG_NAME.into()),
        }))
        .target(Target::new(TargetKind::Stdout))
        .level(log::LevelFilter::Info)
        // noisy dependencies: their warnings only
        .level_for("tao", log::LevelFilter::Warn)
        .level_for("wry", log::LevelFilter::Warn)
        .level_for("reqwest", log::LevelFilter::Warn)
        .level_for("hyper_util", log::LevelFilter::Warn)
        .max_file_size(LOG_MAX_BYTES)
        .rotation_strategy(RotationStrategy::KeepOne)
        .build()
}

/// Remembers the log folder, installs the panic hook and logs the start of the run.
pub fn setup(app: &tauri::App) {
    match app.path().app_log_dir() {
        Ok(dir) => {
            let _ = std::fs::create_dir_all(&dir);
            let _ = LOG_DIR.set(dir);
        }
        Err(e) => log::warn!("no log folder: {e}"),
    }
    install_panic_hook();
    log::info!(
        "SkitchCraft {} starting on {} ({})",
        app.package_info().version,
        os_info::get(),
        std::env::consts::ARCH
    );
}

fn crash_path() -> Option<PathBuf> {
    LOG_DIR.get().map(|d| d.join(CRASH_FILE))
}

/// Logs every panic and writes it to the crash file, then runs the default hook (which prints it).
fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let thread = std::thread::current();
        let report = format!(
            "SkitchCraft {} on {} ({})\nthread '{}' {info}\n\n{}",
            env!("CARGO_PKG_VERSION"),
            os_info::get(),
            std::env::consts::ARCH,
            thread.name().unwrap_or("<unnamed>"),
            std::backtrace::Backtrace::force_capture()
        );
        log::error!("panic: {report}");
        if let Some(path) = crash_path() {
            let _ = std::fs::write(path, &report);
        }
        previous(info);
    }));
}

/// The last `n` lines of `text`.
fn tail(text: &str, n: usize) -> String {
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(n)..].join("\n")
}

fn log_file(dir: &Path) -> PathBuf {
    dir.join(format!("{LOG_NAME}.log"))
}

/// What a bug report needs: version, system, and the end of the log. Paths in the user's home folder are shortened
/// to `~` so the user name does not leave the machine by accident.
#[tauri::command]
pub fn diagnostics(app: AppHandle) -> String {
    let info = app.package_info();
    let webview = tauri::webview_version().unwrap_or_else(|_| "unknown".into());
    let mut out = format!(
        "SkitchCraft {}\nSystem: {} ({})\nWebView: {webview}\nUpdates: {}\n",
        info.version,
        os_info::get(),
        std::env::consts::ARCH,
        if updates_configured(&app) {
            "on"
        } else {
            "off"
        },
    );
    if let Some(text) = LOG_DIR
        .get()
        .and_then(|d| std::fs::read_to_string(log_file(d)).ok())
    {
        out.push_str("\n--- last log lines ---\n");
        out.push_str(&tail(&text, LOG_TAIL_LINES));
        out.push('\n');
    }
    match std::env::home_dir() {
        Some(home) => anonymize(&out, &home.to_string_lossy()),
        None => out,
    }
}

/// `text` with the home folder replaced by `~`.
fn anonymize(text: &str, home: &str) -> String {
    if home.len() < 2 {
        return text.to_owned();
    }
    text.replace(home, "~")
}

/// The report of a panic in an earlier run, once: the file is removed when read.
#[tauri::command]
pub fn take_crash_report() -> Option<String> {
    let path = crash_path()?;
    let text = std::fs::read_to_string(&path).ok()?;
    let _ = std::fs::remove_file(&path);
    let text = match std::env::home_dir() {
        Some(home) => anonymize(&text, &home.to_string_lossy()),
        None => text,
    };
    (!text.trim().is_empty()).then_some(text)
}

/// The log file's path (to show it in the file manager).
#[tauri::command]
pub fn log_path() -> Result<String, CmdError> {
    let dir = LOG_DIR
        .get()
        .ok_or_else(|| CmdError::new("unavailable", "no log folder"))?;
    let file = log_file(dir);
    let path = if file.exists() { file } else { dir.clone() };
    Ok(path.to_string_lossy().into_owned())
}

/// An error seen by the interface (uncaught exception, failed promise), kept in the log.
#[tauri::command]
pub fn log_ui_error(message: String) {
    let message: String = message.chars().take(UI_MESSAGE_MAX).collect();
    log::error!(target: "ui", "{message}");
}

/// `e` with its causes. The text of a network error alone only names the address ("error sending request for url"); why
/// it failed (DNS, refused connection, certificate, timeout) is in its sources.
fn error_chain(e: &dyn std::error::Error) -> String {
    let mut out = e.to_string();
    let mut source = e.source();
    while let Some(cause) = source {
        let text = cause.to_string();
        // some errors already hold the text of their cause
        if !out.contains(&text) {
            out.push_str(": ");
            out.push_str(&text);
        }
        source = cause.source();
    }
    out
}

/// What the interface asks the site for at a failed load of the release notes (RELEASES_URL in ReleaseNotesSheet.tsx).
const SITE_CHECK_URL: &str = "https://skitchcraft.com/download/releases.json";
/// Shorter than the time the update window waits (CHECK_TIMEOUT_MS in UpdateSheet.tsx), so that the reason gets there.
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);

/// Asks the site for the release notes from here and says how it went: "HTTP 200", or the network error with its
/// causes. The webview only says "Failed to fetch", whatever the reason.
#[tauri::command]
pub async fn site_check() -> String {
    let client = match crate::publish::client() {
        Ok(client) => client,
        Err(e) => return e.message,
    };
    let answer = client
        .get(SITE_CHECK_URL)
        .timeout(CHECK_TIMEOUT)
        .send()
        .await;
    match answer {
        Ok(response) => format!("HTTP {}", response.status().as_u16()),
        Err(e) => error_chain(&e),
    }
}

// ---------------------------------------------------------------- updates

/// The update found by the last check, kept for `update_install`.
#[cfg(feature = "updater")]
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

/// Builds without the `updater` feature (the Mac App Store build) cannot update themselves.
#[cfg(not(feature = "updater"))]
#[derive(Default)]
pub struct PendingUpdate(());

#[cfg(feature = "updater")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
}

#[cfg(feature = "updater")]
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
}

/// Updates work in release builds with the `updater` feature whose configuration has the updater's public key (see
/// docs/beta.md). The Mac App Store build has no updater: the store updates the app. Neither does the Flatpak: its
/// files are read-only; a new version is installed from its new `.flatpak` file.
fn updates_configured<R: Runtime>(app: &AppHandle<R>) -> bool {
    cfg!(feature = "updater")
        && !cfg!(debug_assertions)
        && !in_flatpak()
        && app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|u| u.get("pubkey"))
            .and_then(|k| k.as_str())
            .is_some_and(|k| !k.trim().is_empty())
}

/// Whether this build can update itself.
#[tauri::command]
pub fn update_supported(app: AppHandle) -> bool {
    updates_configured(&app)
}

/// Whether the app runs in a Flatpak sandbox (packaging/flatpak).
pub(crate) fn in_flatpak() -> bool {
    cfg!(target_os = "linux") && std::path::Path::new("/.flatpak-info").exists()
}

fn updates_unavailable() -> CmdError {
    CmdError::new("unavailable", "updates are not available in this build")
}

/// Asks the update server for a newer version. `None`: this is the latest one.
#[cfg(feature = "updater")]
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, CmdError> {
    if !updates_configured(&app) {
        return Err(updates_unavailable());
    }
    // only the check has this limit: the download of the update that it returns has none
    let updater = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(update_error)?;
    let found = match updater.check().await {
        Ok(found) => found,
        // A release built one system at a time (`make release-windows`, then `make release-mac`) is online for the
        // other systems first: until this system joins it, there is nothing to install here.
        Err(e) if is_missing_platform(&e) => {
            log::info!("the newer release has no build for this system yet: {e}");
            None
        }
        Err(e) => return Err(update_error(e)),
    };
    let info = found.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
    });
    if let Some(v) = &info {
        log::info!("update available: {}", v.version);
    }
    *pending.0.lock().unwrap_or_else(|e| e.into_inner()) = found;
    Ok(info)
}

/// Downloads and installs the update found by `update_check`, then asks the app to restart (unsaved work is asked
/// about first, as for Quit). Sends `update-progress` events while downloading. On Windows the installer closes the
/// app itself.
#[cfg(feature = "updater")]
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<(), CmdError> {
    let update = pending
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or_else(|| CmdError::new("invalid", "check for updates first"))?;
    log::info!("installing update {}", update.version);
    let mut downloaded = 0u64;
    let emitter = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = emitter.emit("update-progress", UpdateProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(update_error)?;
    log::info!("update installed, restarting");
    app.request_restart();
    Ok(())
}

/// Whether the release online is newer but has no update bundle for this system (yet).
#[cfg(feature = "updater")]
fn is_missing_platform(e: &tauri_plugin_updater::Error) -> bool {
    matches!(
        e,
        tauri_plugin_updater::Error::TargetNotFound(_)
            | tauri_plugin_updater::Error::TargetsNotFound(_)
    )
}

#[cfg(feature = "updater")]
fn update_error(e: tauri_plugin_updater::Error) -> CmdError {
    let message = error_chain(&e);
    log::warn!("update failed: {message}");
    CmdError::new("unavailable", message)
}

#[cfg(not(feature = "updater"))]
#[tauri::command]
pub async fn update_check() -> Result<Option<()>, CmdError> {
    Err(updates_unavailable())
}

#[cfg(not(feature = "updater"))]
#[tauri::command]
pub async fn update_install() -> Result<(), CmdError> {
    Err(updates_unavailable())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tail_keeps_the_last_lines() {
        assert_eq!(tail("a\nb\nc\nd", 2), "c\nd");
        assert_eq!(tail("a\nb", 5), "a\nb");
        assert_eq!(tail("", 3), "");
    }

    #[test]
    fn anonymize_hides_the_home_folder() {
        assert_eq!(
            anonymize("/home/ann/x.png and /home/ann/y", "/home/ann"),
            "~/x.png and ~/y"
        );
        // a root or empty home would replace every slash
        assert_eq!(anonymize("/a/b", "/"), "/a/b");
        assert_eq!(anonymize("/a/b", ""), "/a/b");
    }

    #[derive(Debug)]
    struct Layer(&'static str, Option<Box<Layer>>);
    impl std::fmt::Display for Layer {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(self.0)
        }
    }
    impl std::error::Error for Layer {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            self.1.as_deref().map(|e| e as _)
        }
    }

    #[test]
    fn error_chain_gives_every_cause_once() {
        let os = Layer("No such host is known", None);
        let dns = Layer("dns error: No such host is known", Some(Box::new(os)));
        let top = Layer("error sending request", Some(Box::new(dns)));
        assert_eq!(
            error_chain(&top),
            "error sending request: dns error: No such host is known"
        );
        assert_eq!(error_chain(&Layer("alone", None)), "alone");
    }

    /// A refused connection, through the updater's error type: the reason is in the message, not only the address.
    #[cfg(feature = "updater")]
    #[test]
    fn a_network_error_says_why() {
        crate::tls::install_provider();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/latest.json", listener.local_addr().unwrap());
        drop(listener); // nothing answers there any more
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let error = tauri::async_runtime::block_on(client.get(&url).send()).unwrap_err();
        let error = tauri_plugin_updater::Error::from(error);
        let short = error.to_string();
        let message = update_error(error).message;
        assert!(message.starts_with(&short), "{message}");
        assert!(message.contains("os error"), "{message}");
    }

    #[cfg(feature = "updater")]
    #[test]
    fn a_release_without_this_system_is_no_update() {
        use tauri_plugin_updater::Error;
        assert!(is_missing_platform(&Error::TargetsNotFound(vec![
            "darwin-aarch64-app".into(),
            "darwin-aarch64".into()
        ])));
        assert!(is_missing_platform(&Error::TargetNotFound(
            "windows-x86_64".into()
        )));
        assert!(!is_missing_platform(&Error::ReleaseNotFound));
    }
}
