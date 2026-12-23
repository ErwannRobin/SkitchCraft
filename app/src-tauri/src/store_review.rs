//! Rating the app (issue #242). Tells the UI how this build is distributed and, in the Mac App Store build only, asks
//! StoreKit for its review prompt or opens the app's review page in the App Store. The other builds offer a star on
//! GitHub instead: that is a web page the UI opens by itself (`app/src/support/rating.ts` holds the rules).
//!
//! Nothing is counted or sent here. Apple decides whether its prompt shows (at most three times a year, never when
//! the person turned ratings off), so the app cannot know the result.

use crate::error::CmdError;

/// Whether this is the Mac App Store build: macOS, built with `--no-default-features` (docs/app-store.md), which
/// leaves `web-purchase` out.
pub(crate) const APP_STORE_BUILD: bool =
    cfg!(all(target_os = "macos", not(feature = "web-purchase")));

/// English key of the Help menu entry (menu.rs): a rating in the Mac App Store build, a star on GitHub in the others.
#[cfg(target_os = "macos")]
pub(crate) const RATE_MENU_LABEL: &str = if APP_STORE_BUILD {
    "Rate SkitchCraft\u{2026}"
} else {
    "Star on GitHub\u{2026}"
};

/// The number App Store Connect gives the app ("Apple ID" in App Information), e.g. `1234567890`. **Empty until the
/// app exists there** (docs/app-store.md): Help ▸ Rate SkitchCraft… then asks StoreKit for its prompt instead of
/// opening the review page.
#[cfg(any(test, all(target_os = "macos", not(feature = "web-purchase"))))]
const APP_STORE_ID: &str = "";

/// The app's "write a review" page in the App Store app, or `None` while the id is not a number.
#[cfg(any(test, all(target_os = "macos", not(feature = "web-purchase"))))]
fn review_page_url(app_store_id: &str) -> Option<String> {
    let id = app_store_id.trim();
    (!id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
        .then(|| format!("macappstore://apps.apple.com/app/id{id}?action=write-review"))
}

/// How this build is distributed: `appstore`, `flatpak`, `appimage` or `direct`. The UI asks for an App Store rating
/// in the first, and for a star on GitHub in the others.
#[tauri::command]
pub fn distribution_channel() -> &'static str {
    crate::publish::channel()
}

/// Asks for an App Store review (Mac App Store build only). `from_menu`: the person asked for it (Help ▸ Rate
/// SkitchCraft…), so the review page opens when the app's id is known: StoreKit's prompt may show nothing, which is
/// wrong after a click. Otherwise, and while the id is unknown, StoreKit's prompt. Answers `page` or `prompt`.
#[tauri::command]
pub async fn request_store_review(
    app: tauri::AppHandle,
    from_menu: bool,
) -> Result<&'static str, CmdError> {
    #[cfg(all(target_os = "macos", not(feature = "web-purchase")))]
    {
        let page = if from_menu {
            review_page_url(APP_STORE_ID)
        } else {
            None
        };
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let done = if page.as_deref().is_some_and(mac::open_page) {
                Some("page")
            } else {
                mac::request_review().then_some("prompt")
            };
            let _ = tx.send(done);
        })
        .map_err(|e| CmdError::new("io", e.to_string()))?;
        rx.recv()
            .map_err(|e| CmdError::new("io", e.to_string()))?
            .ok_or_else(|| {
                CmdError::new("unavailable", "this system has no App Store review prompt")
            })
    }
    #[cfg(not(all(target_os = "macos", not(feature = "web-purchase"))))]
    {
        let _ = (app, from_menu);
        Err(CmdError::new(
            "unavailable",
            "App Store reviews need the Mac App Store build",
        ))
    }
}

#[cfg(all(target_os = "macos", not(feature = "web-purchase")))]
mod mac {
    use objc2::runtime::AnyClass;
    use objc2::{msg_send, sel};
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSString, NSURL};

    // StoreKit is not among the frameworks the app links otherwise: this makes the class below exist at run time.
    // SAFETY: the block declares nothing; it only asks the linker for the framework.
    #[link(name = "StoreKit", kind = "framework")]
    unsafe extern "C" {}

    /// Asks StoreKit to show its rating prompt if it sees fit (main thread). False when the system has no such call.
    ///
    /// `+[SKStoreReviewController requestReview]` (macOS 10.14+) is deprecated since macOS 15 in favour of
    /// `AppStore.requestReview(in:)` (macOS 13+), which exists in Swift only: Rust cannot call it without a Swift
    /// shim. The Objective-C call still works; the class and the selector are looked up at run time, so a system
    /// without them (before 10.14, or a future one that removes them) only gets no prompt.
    pub fn request_review() -> bool {
        let Some(class) = AnyClass::get(c"SKStoreReviewController") else {
            return false;
        };
        if class.class_method(sel!(requestReview)).is_none() {
            return false;
        }
        // SAFETY: a class method that takes no argument and returns nothing, called on the main thread.
        let _: () = unsafe { msg_send![class, requestReview] };
        true
    }

    /// Opens the review page in the App Store app; false when the system refused the address.
    pub fn open_page(url: &str) -> bool {
        NSURL::URLWithString(&NSString::from_str(url))
            .is_some_and(|u| NSWorkspace::sharedWorkspace().openURL(&u))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_review_page_needs_a_numeric_id() {
        assert_eq!(
            review_page_url("1234567890").as_deref(),
            Some("macappstore://apps.apple.com/app/id1234567890?action=write-review")
        );
        assert_eq!(
            review_page_url(" 42 ").as_deref(),
            Some("macappstore://apps.apple.com/app/id42?action=write-review")
        );
        for bad in ["", "  ", "id123", "12 34", "123?x=1", "１２３"] {
            assert_eq!(review_page_url(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn the_configured_id_is_empty_or_a_number() {
        assert!(APP_STORE_ID.is_empty() || review_page_url(APP_STORE_ID).is_some());
    }

    #[test]
    fn only_the_mac_app_store_build_is_on_the_appstore_channel() {
        assert_eq!(distribution_channel() == "appstore", APP_STORE_BUILD);
    }
}
