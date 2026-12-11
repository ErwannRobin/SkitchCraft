//! Security-scoped bookmarks of recent files and folders, for the Mac App Store build (docs/app-store.md).
//!
//! In the App Sandbox the app may read a file or folder the user picked only until it quits. A security-scoped
//! bookmark, made while that access lasts, gives it back at the next launch. Each recent path gets one when it is
//! recorded ([`remember`]); at launch every stored bookmark is resolved and its access started ([`restore`]). Access
//! is kept until the app quits.
//!
//! Outside the sandbox (direct download, Windows, Linux) both functions do nothing.

use sc_db::Db;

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
