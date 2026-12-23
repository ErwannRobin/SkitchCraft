//! Multi-file listings, file stats and change watching (PRD §4.2). Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Commands: files and windows".

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use sc_folder::{FolderEntry, SortKey};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::commands::{FolderListing, Shared, blocking};
use crate::error::CmdError;

/// `FileStat` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub exists: bool,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: Option<u64>,
}

/// Active watchers, one set per window label.
#[derive(Default)]
pub struct WatchState(Mutex<HashMap<String, sc_folder::Watcher>>);

/// Called once from `lib.rs` setup (manage the watcher state here).
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(WatchState::default());
    Ok(())
}

/// Stops the watchers of a destroyed window.
pub fn drop_window(app: &AppHandle, label: &str) {
    if let Some(state) = app.try_state::<WatchState>() {
        state
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(label);
    }
}

/// The folder all entries share, or `""` when they come from several folders.
fn common_parent(entries: &[FolderEntry]) -> String {
    let mut parents = entries
        .iter()
        .map(|e| std::path::Path::new(&e.path).parent());
    let Some(Some(first)) = parents.next() else {
        return String::new();
    };
    if parents.all(|p| p == Some(first)) {
        first.to_string_lossy().into_owned()
    } else {
        String::new()
    }
}

/// A virtual listing of explicit files (multi-select open, file association with several files).
#[tauri::command]
pub async fn list_paths(
    state: Shared<'_>,
    paths: Vec<String>,
    sort: Option<SortKey>,
) -> Result<FolderListing, CmdError> {
    let state = state.inner().clone();
    blocking(move || {
        let entries = sc_folder::entries_for_paths(&paths, sort);
        if entries.is_empty() {
            return Err(CmdError::invalid("none of the paths is a supported image"));
        }
        Ok(FolderListing {
            listing_id: state.add_listing(entries.clone()),
            folder: common_parent(&entries),
            entries,
            selected_index: Some(0),
        })
    })
    .await
}

#[tauri::command]
pub async fn file_stat(path: String) -> Result<FileStat, CmdError> {
    blocking(move || Ok(stat(&path))).await
}

fn stat(path: &str) -> FileStat {
    match std::fs::metadata(path) {
        Ok(m) => FileStat {
            exists: true,
            is_dir: m.is_dir(),
            size: m.len(),
            modified_ms: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64),
        },
        Err(_) => FileStat {
            exists: false,
            is_dir: false,
            size: 0,
            modified_ms: None,
        },
    }
}

/// Where Save writes a new picture named `name` in the save folder `folder` (Settings ▸ Save folder): a path no file
/// has yet, `name` itself or `stem (2).ext`, `stem (3).ext`… Nothing is written there by this command. Errors:
/// `not_found` when the folder is gone, `permission_denied` when the app cannot write in it.
#[tauri::command]
pub async fn save_folder_target(folder: String, name: String) -> Result<String, CmdError> {
    blocking(move || {
        free_path_in(Path::new(&folder), &name).map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

fn free_path_in(folder: &Path, name: &str) -> Result<PathBuf, CmdError> {
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\']) {
        return Err(CmdError::invalid(format!("{name:?} is not a file name")));
    }
    if !folder.is_absolute() || !folder.is_dir() {
        return Err(CmdError::new(
            "not_found",
            format!("{} is not a folder", folder.display()),
        ));
    }
    probe_writable(folder)?;
    let file = Path::new(name);
    let stem = file.file_stem().unwrap_or_default().to_string_lossy();
    let ext = file
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let mut path = folder.join(name);
    let mut n = 2;
    // not `exists()`: a dangling link is taken too, and a save would write through it
    while path.symlink_metadata().is_ok() {
        path = folder.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    Ok(path)
}

/// Creates and removes an empty file in `folder`: the one test that also holds for access lists, read-only volumes
/// and the App Sandbox, which the permission bits do not show.
fn probe_writable(folder: &Path) -> Result<(), CmdError> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let probe = folder.join(format!(
        ".skitchcraft-write-test-{}-{stamp}",
        std::process::id()
    ));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            Ok(())
        }
        Err(e) => Err(CmdError::new(
            "permission_denied",
            format!("cannot write in {}: {e}", folder.display()),
        )),
    }
}

/// Replaces the set of paths watched for the calling window; changes arrive as `fs-change` events.
#[tauri::command]
pub async fn watch_paths(
    app: AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, WatchState>,
    paths: Vec<String>,
) -> Result<(), CmdError> {
    let label = window.label().to_string();
    if paths.is_empty() {
        state
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&label);
        return Ok(());
    }
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let target = label.clone();
    let watcher = sc_folder::Watcher::new(&paths, move |change| {
        let _ = app.emit_to(target.as_str(), "fs-change", change);
    })?;
    // Replacing drops (stops) the previous watcher of this window.
    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(label, watcher);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str) -> FolderEntry {
        FolderEntry {
            path: path.into(),
            name: String::new(),
            size: 0,
            modified_ms: 0,
            width: None,
            height: None,
        }
    }

    #[test]
    fn common_parent_is_shared_folder_or_empty() {
        let same = [entry("/a/x.png"), entry("/a/y.png")];
        assert_eq!(common_parent(&same), "/a");
        let mixed = [entry("/a/x.png"), entry("/b/y.png")];
        assert_eq!(common_parent(&mixed), "");
        assert_eq!(common_parent(&[]), "");
    }

    #[test]
    fn file_stat_reports_missing_and_present() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.png");
        std::fs::write(&f, b"abc").unwrap();
        let s = stat(&f.to_string_lossy());
        assert!(s.exists && !s.is_dir && s.size == 3 && s.modified_ms.is_some());
        let m = stat(&dir.path().join("no").to_string_lossy());
        assert!(!m.exists);
    }

    #[test]
    fn save_folder_target_never_takes_an_existing_name() {
        let dir = tempfile::tempdir().unwrap();
        let name = "Screenshot 2026-01-02 at 10.00.00.png";
        assert_eq!(
            free_path_in(dir.path(), name).unwrap(),
            dir.path().join(name)
        );
        std::fs::write(dir.path().join(name), b"x").unwrap();
        let second = dir.path().join("Screenshot 2026-01-02 at 10.00.00 (2).png");
        assert_eq!(free_path_in(dir.path(), name).unwrap(), second);
        std::fs::write(&second, b"x").unwrap();
        assert_eq!(
            free_path_in(dir.path(), name).unwrap(),
            dir.path().join("Screenshot 2026-01-02 at 10.00.00 (3).png")
        );
        // nothing is left behind by the write test, and nothing was created
        let mut names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(
            names,
            [
                "Screenshot 2026-01-02 at 10.00.00 (2).png",
                "Screenshot 2026-01-02 at 10.00.00.png"
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn save_folder_target_skips_a_dangling_link() {
        let dir = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(dir.path().join("gone"), dir.path().join("a.png")).unwrap();
        assert_eq!(
            free_path_in(dir.path(), "a.png").unwrap(),
            dir.path().join("a (2).png")
        );
    }

    #[test]
    fn save_folder_target_reports_a_missing_folder_and_a_bad_name() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("gone");
        assert_eq!(free_path_in(&gone, "a.png").unwrap_err().code, "not_found");
        // a file is not a folder
        let file = dir.path().join("file");
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(free_path_in(&file, "a.png").unwrap_err().code, "not_found");
        assert_eq!(
            free_path_in(Path::new("relative"), "a.png")
                .unwrap_err()
                .code,
            "not_found"
        );
        for bad in ["", ".", "..", "../a.png", "sub/a.png", "sub\\a.png"] {
            assert_eq!(
                free_path_in(dir.path(), bad).unwrap_err().code,
                "invalid",
                "{bad:?}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn save_folder_target_reports_a_read_only_folder() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let locked = dir.path().join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();
        // the administrator writes anywhere: nothing to check then
        if std::fs::write(locked.join("probe"), b"x").is_ok() {
            return;
        }
        assert_eq!(
            free_path_in(&locked, "a.png").unwrap_err().code,
            "permission_denied"
        );
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}
