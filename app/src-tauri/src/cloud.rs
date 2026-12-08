//! Cloud storage folders found on this computer (iCloud Drive, Dropbox, Google Drive, OneDrive, Box), for the
//! export sheet's "Send to" list: saving into one of them syncs the file.

use std::path::{Path, PathBuf};

use crate::error::CmdError;

/// A cloud folder as the UI wants it.
#[derive(serde::Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudFolder {
    pub id: String,
    pub name: String,
    pub path: String,
    pub icon: Option<String>,
}

/// What a directory name says about a cloud provider: (id, provider name, account part).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub account: Option<String>,
}

/// Classifies a directory name found in `~/Library/CloudStorage` or in the home folder.
/// `Dropbox`, `Dropbox-Personal`, `GoogleDrive-me@x.com`, `Google Drive`, `OneDrive - Acme`, `Box-Box`, `iCloudDrive`...
pub fn classify(dir: &str) -> Option<Provider> {
    const KNOWN: [(&str, &str, &str); 6] = [
        ("dropbox", "dropbox", "Dropbox"),
        ("googledrive", "gdrive", "Google Drive"),
        ("google drive", "gdrive", "Google Drive"),
        ("onedrive", "onedrive", "OneDrive"),
        ("iclouddrive", "icloud", "iCloud Drive"),
        ("box", "box", "Box"),
    ];
    let lower = dir.to_lowercase();
    for (prefix, id, name) in KNOWN {
        let Some(rest) = lower.strip_prefix(prefix) else {
            continue;
        };
        // "Box" must be the whole word: not "Boxes"
        if !(rest.is_empty() || rest.starts_with(['-', ' '])) {
            continue;
        }
        // the account keeps its original case: cut the same number of characters from `dir`
        let tail: String = dir.chars().skip(prefix.chars().count()).collect();
        let account = tail.trim_matches(|c: char| c == '-' || c.is_whitespace());
        // "Box-Box" and "Dropbox-Dropbox" carry no information
        let account = (!account.is_empty() && !account.eq_ignore_ascii_case(name))
            .then(|| account.to_string());
        return Some(Provider { id, name, account });
    }
    None
}

/// Display name: the provider, plus the account when several folders share the provider.
pub fn display_names(found: &[Provider]) -> Vec<String> {
    found
        .iter()
        .map(|p| {
            let several = found.iter().filter(|q| q.id == p.id).count() > 1;
            match (&p.account, several) {
                (Some(a), true) => format!("{} ({a})", p.name),
                _ => p.name.to_string(),
            }
        })
        .collect()
}

/// Folders to look at, in order, below `home`: iCloud Drive, `Library/CloudStorage/*`, then folders of the home
/// (legacy sync folders; on Windows, the usual `OneDrive`, `Dropbox`, `iCloudDrive`, `Google Drive`, `Box`).
fn candidates(home: &Path) -> Vec<(Provider, PathBuf)> {
    let mut out = Vec::new();
    let icloud = home.join("Library/Mobile Documents/com~apple~CloudDocs");
    if icloud.is_dir() {
        out.push((
            Provider {
                id: "icloud",
                name: "iCloud Drive",
                account: None,
            },
            icloud,
        ));
    }
    for dir in [home.join("Library/CloudStorage"), home.to_path_buf()] {
        let mut entries: Vec<(String, PathBuf)> = std::fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.path().is_dir())
            .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
            .collect();
        entries.sort();
        for (name, path) in entries {
            let Some(p) = classify(&name) else { continue };
            // Google Drive keeps the files in a "My Drive" subfolder
            let path = if p.id == "gdrive" && path.join("My Drive").is_dir() {
                path.join("My Drive")
            } else {
                path
            };
            out.push((p, path));
        }
    }
    out
}

/// The cloud folders below `home`, existing only and de-duplicated by canonical path.
pub fn find(home: &Path) -> Vec<(Provider, PathBuf)> {
    let mut seen = std::collections::HashSet::new();
    candidates(home)
        .into_iter()
        .filter(|(_, p)| {
            let key = std::fs::canonicalize(p).unwrap_or_else(|_| p.clone());
            seen.insert(key)
        })
        .collect()
}

fn home_dir() -> Option<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var)
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
}

/// The cloud storage folders on this computer, with their Finder icons on macOS.
#[tauri::command]
pub async fn cloud_folders(app: tauri::AppHandle) -> Result<Vec<CloudFolder>, CmdError> {
    let Some(home) = home_dir() else {
        return Ok(Vec::new());
    };
    let found = find(&home);
    let names = display_names(&found.iter().map(|(p, _)| p.clone()).collect::<Vec<_>>());
    let paths: Vec<String> = found
        .iter()
        .map(|(_, p)| p.to_string_lossy().into_owned())
        .collect();
    let icons = icons(&app, &paths)?;
    Ok(found
        .iter()
        .zip(names)
        .zip(paths)
        .zip(icons)
        .map(|((((p, _), name), path), icon)| CloudFolder {
            id: p.id.to_string(),
            name,
            path,
            icon,
        })
        .collect())
}

#[cfg(target_os = "macos")]
fn icons(app: &tauri::AppHandle, paths: &[String]) -> Result<Vec<Option<String>>, CmdError> {
    let (tx, rx) = std::sync::mpsc::channel();
    let paths = paths.to_vec();
    app.run_on_main_thread(move || {
        let _ = tx.send(
            paths
                .iter()
                .map(|p| {
                    crate::share::mac::file_icon_png(p).map(|png| crate::share::data_url(&png))
                })
                .collect::<Vec<_>>(),
        );
    })
    .map_err(|e| CmdError::new("io", e.to_string()))?;
    rx.recv().map_err(|e| CmdError::new("io", e.to_string()))
}

#[cfg(not(target_os = "macos"))]
fn icons(_app: &tauri::AppHandle, paths: &[String]) -> Result<Vec<Option<String>>, CmdError> {
    Ok(paths.iter().map(|_| None).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(dir: &str) -> (&'static str, &'static str, Option<String>) {
        let c = classify(dir).unwrap_or_else(|| panic!("{dir} not classified"));
        (c.id, c.name, c.account)
    }

    #[test]
    fn classifies_cloud_storage_names() {
        assert_eq!(p("Dropbox"), ("dropbox", "Dropbox", None));
        assert_eq!(
            p("Dropbox-Personal"),
            ("dropbox", "Dropbox", Some("Personal".into()))
        );
        assert_eq!(
            p("GoogleDrive-Me@X.com"),
            ("gdrive", "Google Drive", Some("Me@X.com".into()))
        );
        assert_eq!(p("OneDrive"), ("onedrive", "OneDrive", None));
        assert_eq!(
            p("OneDrive-Acme"),
            ("onedrive", "OneDrive", Some("Acme".into()))
        );
        assert_eq!(
            p("OneDrive - Acme Corp"),
            ("onedrive", "OneDrive", Some("Acme Corp".into()))
        );
        assert_eq!(p("Box-Box"), ("box", "Box", None));
        assert_eq!(p("Google Drive"), ("gdrive", "Google Drive", None));
        assert_eq!(p("iCloudDrive"), ("icloud", "iCloud Drive", None));
    }

    #[test]
    fn ignores_other_names() {
        for n in [
            "Boxes",
            "Documents",
            "Downloads",
            "Library",
            "Boxcar",
            "",
            "drive",
        ] {
            assert!(classify(n).is_none(), "{n}");
        }
    }

    #[test]
    fn account_only_when_several() {
        let one = vec![classify("GoogleDrive-a@x.com").unwrap()];
        assert_eq!(display_names(&one), vec!["Google Drive"]);
        let two = vec![
            classify("GoogleDrive-a@x.com").unwrap(),
            classify("Dropbox").unwrap(),
            classify("GoogleDrive-b@x.com").unwrap(),
        ];
        assert_eq!(
            display_names(&two),
            vec![
                "Google Drive (a@x.com)",
                "Dropbox",
                "Google Drive (b@x.com)"
            ]
        );
    }

    #[test]
    fn finds_existing_folders_in_order_without_duplicates() {
        let home = std::env::temp_dir().join(format!("sc-cloud-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let mk = |s: &str| std::fs::create_dir_all(home.join(s)).unwrap();
        mk("Library/Mobile Documents/com~apple~CloudDocs");
        mk("Library/CloudStorage/Dropbox");
        mk("Library/CloudStorage/GoogleDrive-me@x.com/My Drive");
        mk("Library/CloudStorage/OneDrive-Acme");
        mk("Documents");
        mk("Box");
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            home.join("Library/CloudStorage/Dropbox"),
            home.join("Dropbox"),
        )
        .unwrap();
        let found = find(&home);
        let ids: Vec<&str> = found.iter().map(|(p, _)| p.id).collect();
        assert_eq!(ids, ["icloud", "dropbox", "gdrive", "onedrive", "box"]);
        assert!(found[2].1.ends_with("GoogleDrive-me@x.com/My Drive"));
        let _ = std::fs::remove_dir_all(&home);
    }
}
