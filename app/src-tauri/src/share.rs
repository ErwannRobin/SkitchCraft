//! Share menu (macOS): the system's sharing services for a picture (AirDrop, Mail, Messages, Notes, Photos...) and
//! "Set Desktop Picture". The UI writes the annotated picture to a temporary file and asks for a service by name.

use crate::error::CmdError;

/// Titles of the sharing services that can take a PNG picture, in the system's order (built for the Share menu).
pub fn service_titles() -> Vec<String> {
    #[cfg(target_os = "macos")]
    {
        mac::titles()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

/// Shares `path` with the service called `title` (a title from `service_titles`).
#[tauri::command]
pub async fn share_file(
    app: tauri::AppHandle,
    title: String,
    path: String,
) -> Result<(), CmdError> {
    check(&path)?;
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(mac::share(&title, &path));
        })
        .map_err(|e| CmdError::new("io", e.to_string()))?;
        rx.recv().map_err(|e| CmdError::new("io", e.to_string()))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, title);
        Err(CmdError::new("unavailable", "sharing needs macOS"))
    }
}

/// Makes `path` the desktop picture of the main screen.
#[tauri::command]
pub async fn set_desktop_picture(app: tauri::AppHandle, path: String) -> Result<(), CmdError> {
    check(&path)?;
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(mac::desktop(&path));
        })
        .map_err(|e| CmdError::new("io", e.to_string()))?;
        rx.recv().map_err(|e| CmdError::new("io", e.to_string()))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err(CmdError::new(
            "unavailable",
            "setting the desktop picture needs macOS",
        ))
    }
}

fn check(path: &str) -> Result<(), CmdError> {
    if std::path::Path::new(path).is_file() {
        Ok(())
    } else {
        Err(CmdError::invalid("the picture to share is missing"))
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSScreen, NSSharingService, NSWorkspace};
    use objc2_foundation::{MainThreadMarker, NSArray, NSDictionary, NSString, NSURL};

    use crate::error::CmdError;

    fn url(path: &str) -> Retained<NSURL> {
        NSURL::fileURLWithPath(&NSString::from_str(path))
    }

    #[allow(deprecated)]
    fn services_for(path: &str) -> Vec<Retained<NSSharingService>> {
        let u = url(path);
        let item: &AnyObject = &u;
        let items = NSArray::from_slice(&[item]);
        // SAFETY: an array holding one file URL, as the API expects.
        unsafe { NSSharingService::sharingServicesForItems(&items) }.to_vec()
    }

    /// A tiny PNG in the temporary folder, to ask which services take pictures.
    fn sample() -> Option<String> {
        const PNG: &[u8] = &[
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52,
            0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1F, 0x15, 0xC4, 0x89, 0, 0, 0, 0x0D, 0x49,
            0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xF8, 0xFF, 0xFF, 0x3F, 0, 0x05, 0xFE, 0x02, 0xFE,
            0xA7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];
        let p = std::env::temp_dir().join("SkitchCraft-share-probe.png");
        std::fs::write(&p, PNG).ok()?;
        Some(p.to_string_lossy().into_owned())
    }

    pub fn titles() -> Vec<String> {
        let Some(p) = sample() else { return Vec::new() };
        services_for(&p)
            .iter()
            .map(|s| s.title().to_string())
            .collect()
    }

    pub fn share(title: &str, path: &str) -> Result<(), CmdError> {
        let services = services_for(path);
        let Some(s) = services.iter().find(|s| s.title().to_string() == title) else {
            return Err(CmdError::new(
                "unavailable",
                format!("“{title}” is not available"),
            ));
        };
        let u = url(path);
        let item: &AnyObject = &u;
        let items = NSArray::from_slice(&[item]);
        // SAFETY: called on the main thread with a file URL item.
        unsafe { s.performWithItems(&items) };
        Ok(())
    }

    pub fn desktop(path: &str) -> Result<(), CmdError> {
        let mtm =
            MainThreadMarker::new().ok_or_else(|| CmdError::new("io", "not on the main thread"))?;
        let screen = NSScreen::mainScreen(mtm).ok_or_else(|| CmdError::new("io", "no screen"))?;
        let ws = NSWorkspace::sharedWorkspace();
        let options = NSDictionary::new();
        // SAFETY: a file URL, the main screen and empty options, on the main thread.
        unsafe { ws.setDesktopImageURL_forScreen_options_error(&url(path), &screen, &options) }
            .map_err(|e| CmdError::new("io", e.localizedDescription().to_string()))
    }
}
