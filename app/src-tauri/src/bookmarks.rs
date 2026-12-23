//! Security-scoped bookmarks of recent files and folders, for the Mac App Store build (docs/app-store.md).
//!
//! In the App Sandbox the app may read a file or folder the user picked only until it quits. A security-scoped
//! bookmark, made while that access lasts, gives it back at the next launch. Each recent path gets one when it is
//! recorded ([`remember`]); at launch every stored bookmark is resolved and its access started ([`restore`]). Access
//! is kept until the app quits.
//!
//! Outside the sandbox (direct download, Windows, Linux) both functions do nothing.
//!
//! The save folder of the settings ([`set_save_folder`]) has a bookmark too, kept in a preference: the rows of the
//! `bookmarks` table leave with their recent file, and this folder must stay writable for as long as it is set.

use sc_db::{Db, DbError};
use serde_json::Value;

/// Preference: the folder Save writes new pictures to (absent or null: Save asks where). Read by the UI.
pub const SAVE_FOLDER_PREF: &str = "save.folder";
/// Preference: the security-scoped bookmark of that folder, in base64 (null outside the sandbox).
const SAVE_FOLDER_BOOKMARK_PREF: &str = "save.folderBookmark";

/// Stores the save folder (`None`: none) and, in the sandbox, a bookmark of it. Call it while the app can reach the
/// folder (the user just picked it): the bookmark gives that access back at the next launches.
pub fn set_save_folder(db: &Db, path: Option<&str>) -> Result<(), DbError> {
    let folder = path.map_or(Value::Null, |p| Value::String(p.to_owned()));
    db.pref_set(SAVE_FOLDER_PREF, &folder)?;
    db.pref_set(SAVE_FOLDER_BOOKMARK_PREF, &save_folder_bookmark(path))
}

/// The bookmark of `path` as a preference value; null outside the sandbox, without a folder, or when macOS refuses.
fn save_folder_bookmark(path: Option<&str>) -> Value {
    #[cfg(target_os = "macos")]
    if let Some(path) = path.filter(|_| sandboxed()) {
        match mac::create(path) {
            Ok(data) => return Value::String(encode(&data)),
            Err(e) => log::warn!("cannot bookmark the save folder {path}: {e}"),
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = path;
    Value::Null
}

/// Starts access to the save folder from its bookmark. A folder that was moved or renamed is followed; a bookmark
/// that no longer resolves is dropped (the folder stays set: Save then says it cannot use it and asks where to save).
#[cfg(target_os = "macos")]
fn restore_save_folder(db: &Db) {
    let stored = db.pref_get(SAVE_FOLDER_BOOKMARK_PREF).ok().flatten();
    let Some(data) = stored.as_ref().and_then(Value::as_str).and_then(decode) else {
        return;
    };
    match mac::open(&data) {
        Ok(resolved) => {
            let known = db.pref_get(SAVE_FOLDER_PREF).ok().flatten();
            if !resolved.path.is_empty()
                && known.as_ref().and_then(Value::as_str) != Some(&resolved.path)
            {
                log::info!("the save folder is now at {}", resolved.path);
                let _ = db.pref_set(SAVE_FOLDER_PREF, &Value::String(resolved.path));
            }
            if let Some(fresh) = resolved.fresh {
                let _ = db.pref_set(SAVE_FOLDER_BOOKMARK_PREF, &Value::String(encode(&fresh)));
            }
        }
        Err(e) => {
            log::info!("dropping the bookmark of the save folder: {e}");
            let _ = db.pref_set(SAVE_FOLDER_BOOKMARK_PREF, &Value::Null);
        }
    }
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn encode(data: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(data)
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn decode(text: &str) -> Option<Vec<u8>> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.decode(text).ok()
}

/// Stores a bookmark of `path`, which the app can read now (the user just opened, saved or browsed it).
pub fn remember(db: &Db, path: &str) {
    if !sandboxed() {
        return;
    }
    #[cfg(target_os = "macos")]
    match mac::create(path) {
        Ok(data) => {
            if let Err(e) = db.bookmark_set(path, &data) {
                log::warn!("cannot store the bookmark of {path}: {e}");
            }
        }
        Err(e) => log::warn!("cannot bookmark {path}: {e}"),
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (db, path);
}

/// Resolves every stored bookmark and starts access to it. A bookmark that no longer resolves is dropped; a stale one
/// is made again.
pub fn restore(db: &Db) {
    if !sandboxed() {
        return;
    }
    #[cfg(target_os = "macos")]
    for (path, data) in db.bookmark_list().unwrap_or_default() {
        match mac::open(&data) {
            Ok(resolved) => {
                if resolved.path != path {
                    log::info!("bookmarked {path} is now at {}", resolved.path);
                }
                if let Some(fresh) = resolved.fresh {
                    let _ = db.bookmark_set(&path, &fresh);
                }
            }
            Err(e) => {
                log::info!("dropping the bookmark of {path}: {e}");
                let _ = db.bookmark_remove(&path);
            }
        }
    }
    #[cfg(target_os = "macos")]
    restore_save_folder(db);
    #[cfg(not(target_os = "macos"))]
    let _ = db;
}

/// Whether the app runs in the App Sandbox (macOS sets this variable for every sandboxed process).
pub fn sandboxed() -> bool {
    cfg!(target_os = "macos") && std::env::var_os("APP_SANDBOX_CONTAINER_ID").is_some()
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::runtime::Bool;
    use objc2_foundation::{
        NSData, NSString, NSURL, NSURLBookmarkCreationOptions, NSURLBookmarkResolutionOptions,
    };

    pub struct Resolved {
        /// Where the bookmarked item is now.
        pub path: String,
        /// A new bookmark, when the stored one was stale.
        pub fresh: Option<Vec<u8>>,
    }

    pub fn create(path: &str) -> Result<Vec<u8>, String> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        bookmark(&url)
    }

    fn bookmark(url: &NSURL) -> Result<Vec<u8>, String> {
        url.bookmarkDataWithOptions_includingResourceValuesForKeys_relativeToURL_error(
            NSURLBookmarkCreationOptions::WithSecurityScope,
            None,
            None,
        )
        .map(|d| d.to_vec())
        .map_err(|e| e.localizedDescription().to_string())
    }

    pub fn open(data: &[u8]) -> Result<Resolved, String> {
        let data = NSData::with_bytes(data);
        let mut stale = Bool::NO;
        // SAFETY: `stale` is a valid pointer for the duration of the call.
        let url = unsafe {
            NSURL::URLByResolvingBookmarkData_options_relativeToURL_bookmarkDataIsStale_error(
                &data,
                NSURLBookmarkResolutionOptions::WithSecurityScope
                    | NSURLBookmarkResolutionOptions::WithoutUI
                    | NSURLBookmarkResolutionOptions::WithoutMounting,
                None,
                &mut stale,
            )
        }
        .map_err(|e| e.localizedDescription().to_string())?;
        // SAFETY: a plain message to a file URL. The matching stop is never sent: access lasts until the app quits.
        if !unsafe { url.startAccessingSecurityScopedResource() } {
            return Err("access refused".into());
        }
        let path = url.path().map(|p| p.to_string()).unwrap_or_default();
        let fresh = if stale.as_bool() {
            bookmark(&url).ok()
        } else {
            None
        };
        Ok(Resolved { path, fresh })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_folder_is_stored_and_cleared() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.pref_get(SAVE_FOLDER_PREF).unwrap(), None);
        set_save_folder(&db, Some("/Users/me/Shots")).unwrap();
        assert_eq!(
            db.pref_get(SAVE_FOLDER_PREF).unwrap(),
            Some(Value::String("/Users/me/Shots".into()))
        );
        // the tests do not run in the App Sandbox: no bookmark is made
        assert_eq!(
            db.pref_get(SAVE_FOLDER_BOOKMARK_PREF).unwrap(),
            Some(Value::Null)
        );
        set_save_folder(&db, None).unwrap();
        assert_eq!(db.pref_get(SAVE_FOLDER_PREF).unwrap(), Some(Value::Null));
    }

    #[test]
    fn bookmark_data_survives_its_text_form() {
        let data = [0u8, 1, 2, 250, 255];
        assert_eq!(decode(&encode(&data)).as_deref(), Some(&data[..]));
        assert_eq!(decode("not base64!"), None);
    }
}
