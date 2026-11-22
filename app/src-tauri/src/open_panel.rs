//! One "Open" panel for pictures and folders together (macOS). The dialog plugin's panel picks files or folders, never
//! both; an `NSOpenPanel` with both switched on does.

#[cfg(target_os = "macos")]
use crate::commands::blocking;
use crate::error::CmdError;

/// Shows the Open panel as a sheet of `window` and returns the chosen files and folders ([] when cancelled).
/// `extensions` are the file extensions (no dot) the panel enables; folders stay selectable whatever they are.
/// macOS only: elsewhere it fails with the code "unavailable" and the UI falls back to the plugin's panels.
#[tauri::command]
pub async fn pick_open_paths(
    window: tauri::WebviewWindow,
    extensions: Vec<String>,
) -> Result<Vec<String>, CmdError> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        let w = window.clone();
        window
            .run_on_main_thread(move || mac::open(&w, &extensions, tx))
            .map_err(|e| CmdError::new("io", e.to_string()))?;
        // the sheet answers later from the main thread; wait for it off the async workers
        blocking(move || {
            rx.recv()
                .map_err(|e| CmdError::new("io", e.to_string()))?
        })
        .await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, extensions);
        Err(CmdError::new("unavailable", "the combined Open panel needs macOS"))
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::sync::mpsc::Sender;

    use block2::RcBlock;
    use objc2_app_kit::{NSModalResponse, NSModalResponseOK, NSOpenPanel, NSWindow};
    use objc2_foundation::{MainThreadMarker, NSArray, NSString};

    use crate::error::CmdError;

    /// Builds and shows the panel (main thread). The answer is sent once, from the completion handler.
    pub fn open(
        window: &tauri::WebviewWindow,
        extensions: &[String],
        tx: Sender<Result<Vec<String>, CmdError>>,
    ) {
        let Some(mtm) = MainThreadMarker::new() else {
            let _ = tx.send(Err(CmdError::new("io", "not on the main thread")));
            return;
        };
        let panel = NSOpenPanel::openPanel(mtm);
        panel.setCanChooseFiles(true);
        panel.setCanChooseDirectories(true);
        panel.setAllowsMultipleSelection(true);
        panel.setResolvesAliases(true);
        panel.setTitle(Some(&NSString::from_str("Open")));
        panel.setPrompt(Some(&NSString::from_str("Open")));
        if !extensions.is_empty() {
            let types: Vec<_> = extensions.iter().map(|e| NSString::from_str(e)).collect();
            let refs: Vec<&NSString> = types.iter().map(|s| &**s).collect();
            // The path-extension filter only greys out files; folders remain choosable and enterable.
            #[allow(deprecated)]
            panel.setAllowedFileTypes(Some(&NSArray::from_slice(&refs)));
        }

        let sheet_panel = panel.clone();
        let handler = RcBlock::new(move |response: NSModalResponse| {
            let paths = if response == NSModalResponseOK {
                sheet_panel
                    .URLs()
                    .iter()
                    .filter_map(|u| u.path().map(|p| p.to_string()))
                    .collect()
            } else {
                Vec::new()
            };
            let _ = tx.send(Ok(paths));
        });

        let parent = window.ns_window().ok().filter(|p| !p.is_null());
        match parent {
            Some(ptr) => {
                // SAFETY: Tauri hands out the window's NSWindow pointer; we are on the main thread.
                let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
                panel.beginSheetModalForWindow_completionHandler(ns, &handler);
            }
            None => {
                // no window to hang a sheet on: an application-modal panel instead
                let response = panel.runModal();
                handler.call((response,));
            }
        }
    }
}
