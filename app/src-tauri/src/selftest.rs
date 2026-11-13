//! End-to-end self-test mode: enabled by `SC_SELFTEST=<output.json>`.
//!
//! The UI runs its probes after the initial open and calls `selftest_report`, which writes
//! the JSON and exits the app. A watchdog guarantees the process ends even if the UI hangs.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::Value;

const WATCHDOG_SECS: u64 = 90;

static REPORTED: AtomicBool = AtomicBool::new(false);

/// Output path from `SC_SELFTEST`, or `None` when unset or empty.
pub fn output_path() -> Option<PathBuf> {
    let v = std::env::var_os("SC_SELFTEST")?;
    if v.is_empty() { None } else { Some(v.into()) }
}

fn write_report(path: &Path, report: &Value) -> std::io::Result<()> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        let _ = std::fs::create_dir_all(parent);
    }
    let text = serde_json::to_string_pretty(report).map_err(std::io::Error::other)?;
    std::fs::write(path, text)
}

/// Starts the 90 s watchdog thread when self-test is enabled.
pub fn start_watchdog() {
    let Some(path) = output_path() else { return };
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(WATCHDOG_SECS));
        if REPORTED.load(Ordering::SeqCst) {
            return;
        }
        let _ = write_report(
            &path,
            &serde_json::json!({ "ok": false, "error": "timeout" }),
        );
        std::process::exit(2);
    });
}

/// Brings the main window to the front so the webview is not throttled as occluded.
pub fn focus_main_window(app: &tauri::AppHandle) {
    use tauri::Manager;
    if output_path().is_none() {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn selftest_enabled() -> bool {
    output_path().is_some()
}

#[tauri::command]
pub fn selftest_report(app: tauri::AppHandle, report: Value) -> Result<(), String> {
    let path = output_path().ok_or_else(|| "self-test is not enabled".to_string())?;
    REPORTED.store(true, Ordering::SeqCst);
    let ok = report.get("ok").and_then(Value::as_bool) == Some(true);
    write_report(&path, &report).map_err(|e| e.to_string())?;
    app.exit(if ok { 0 } else { 1 });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_pretty_json_and_creates_parent() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sub").join("r.json");
        write_report(&p, &serde_json::json!({ "ok": true })).unwrap();
        let back: Value = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
        assert_eq!(back["ok"], true);
    }
}
