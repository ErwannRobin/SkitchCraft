//! Native application menu (macOS only; PRD §6.5). Windows and Linux draw the same menus in the app's own title bar
//! (`app/src/platform/windowsMenu.ts`). Owner: platform agent.
//! Contract: `docs/p0-completion.md`, section "Native menu". Items emit `menu-command { id }` to the focused window.

use std::sync::Mutex;

/// Newest-first recent paths, kept so `set_recents` works before the menu is built.
static RECENTS: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn remember_recents(paths: &[String]) {
    *RECENTS.lock().unwrap_or_else(|e| e.into_inner()) = paths.to_vec();
}

/// Image commands, in menu order: `(ImageCommand id, title, accelerator)`.
/// Keep in sync with `IMAGE_COMMANDS` in `app/src/edit/commands.ts` and `IMAGE_ITEMS` in `app/src/platform/windowsMenu.ts`.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const IMAGE_ITEMS: &[(&str, &str, Option<&str>)] = &[
    ("removeBackground", "Remove Background", None),
    ("transparentArea", "Make an Area Transparent", None),
    ("transparentColor", "Make a Color Transparent", None),
    ("upscale2", "Upscale 2\u{d7}", None),
    ("upscale4", "Upscale 4\u{d7}", None),
    ("replace", "Replace Image\u{2026}", None),
    ("crop", "Crop", None),
    ("extend", "Extend Canvas\u{2026}", None),
    ("backdrop", "Backdrop\u{2026}", None),
    ("languages", "Languages\u{2026}", None),
    ("straighten", "Straighten", None),
    ("redEye", "Fix Red Eyes", None),
    ("rotateLeft", "Rotate Left", Some("CmdOrCtrl+L")),
    ("rotateRight", "Rotate Right", Some("CmdOrCtrl+R")),
    ("flipHorizontal", "Flip Horizontal", None),
    ("flipVertical", "Flip Vertical", None),
    ("rotateAngle", "Rotate by Angle\u{2026}", None),
    ("resize", "Resize\u{2026}", None),
    ("adjust", "Adjust Colors\u{2026}", None),
];

/// Id prefixes of the custom items; predefined items have numeric ids and are never forwarded.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const COMMAND_PREFIXES: &[&str] = &[
    "app.", "file.", "recent.", "edit.", "arrange.", "view.", "panel.", "image.", "capture.",
    "record.", "help.", "window.", "share.",
];

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn is_command_id(id: &str) -> bool {
    COMMAND_PREFIXES.iter().any(|p| id.starts_with(p))
}

// ---------------------------------------------------------------- translated labels
//
// The menu is written in English; the UI sends the translations of every label (`menu_strings` lists them) for the
// language it shows, and the menu is built again.

static LABELS: Mutex<Option<std::collections::HashMap<String, String>>> = Mutex::new(None);
static USED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The label `en` in the interface language (English until the UI sends translations). Also used by the menu icon
/// (`tray.rs`) on every system.
pub fn tr(en: &str) -> String {
    let mut used = USED.lock().unwrap_or_else(|e| e.into_inner());
    if !used.iter().any(|u| u == en) {
        used.push(en.to_owned());
    }
    LABELS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .and_then(|m| m.get(en).cloned())
        .unwrap_or_else(|| en.to_owned())
}

/// Every English label of the menu, for the UI to translate.
#[tauri::command]
pub fn menu_strings() -> Vec<String> {
    USED.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Translations of the menu labels (English label -> label); the menu is built again with them.
#[tauri::command]
pub fn set_menu_labels(app: tauri::AppHandle, labels: std::collections::HashMap<String, String>) {
    *LABELS.lock().unwrap_or_else(|e| e.into_inner()) = Some(labels);
    #[cfg(target_os = "macos")]
    mac::rebuild(&app);
    crate::tray::rebuild(&app);
}

#[cfg(target_os = "macos")]
pub use mac::{screens_changed, set_recents, setup};

/// A window got the focus: a screen may have been plugged in or out since, which changes "Record screen" (it asks
/// which screen when there are several). No-op outside macOS.
#[cfg(not(target_os = "macos"))]
pub fn screens_changed(_app: &tauri::AppHandle) {}

/// Called once from `lib.rs` setup: builds and installs the menu on macOS (no menu bar elsewhere).
#[cfg(not(target_os = "macos"))]
pub fn setup(_app: &mut tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// Rebuilds File ▸ Open Recent from `paths` (newest first). No-op outside macOS.
#[cfg(not(target_os = "macos"))]
pub fn set_recents(_app: &tauri::AppHandle, paths: &[String]) {
    remember_recents(paths);
}

#[cfg(target_os = "macos")]
mod mac {
    use std::path::Path;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, Ordering};

    use serde_json::json;
    use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu, SubmenuBuilder};
    use tauri::{AppHandle, Emitter, Manager, Wry};

    use super::{IMAGE_ITEMS, RECENTS, is_command_id, remember_recents, tr};

    /// The menu shows "Record screen…": recording the screen first asks which one (several screens).
    static SCREEN_ASKS: AtomicBool = AtomicBool::new(false);

    fn screen_asks(app: &AppHandle) -> bool {
        app.available_monitors().is_ok_and(|m| m.len() > 1)
    }

    /// Builds the menu again when the number of screens changed "Record screen" (see `super::screens_changed`).
    pub fn screens_changed(app: &AppHandle) {
        if screen_asks(app) != SCREEN_ASKS.load(Ordering::Relaxed) {
            rebuild(app);
        }
    }

    /// Handle to File ▸ Open Recent, so `set_recents` can rebuild it.
    struct RecentsMenu(Mutex<Submenu<Wry>>);

    fn item(
        app: &AppHandle,
        id: &str,
        text: &str,
        accel: Option<&str>,
    ) -> tauri::Result<MenuItem<Wry>> {
        MenuItem::with_id(app, id, tr(text), true, accel)
    }

    /// Items of Open Recent: one per path, then a separator and "Clear Menu".
    fn recents_items(
        app: &AppHandle,
        paths: &[String],
    ) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
        let mut out: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
        for p in paths {
            let name = Path::new(p)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(p.as_str());
            out.push(Box::new(item(app, &format!("recent.{p}"), name, None)?));
        }
        out.push(Box::new(PredefinedMenuItem::separator(app)?));
        out.push(Box::new(MenuItem::with_id(
            app,
            "file.clearRecents",
            tr("Clear Menu"),
            !paths.is_empty(),
            None::<&str>,
        )?));
        Ok(out)
    }

    fn fill_recents(app: &AppHandle, sub: &Submenu<Wry>, paths: &[String]) -> tauri::Result<()> {
        for existing in sub.items()? {
            sub.remove(&existing)?;
        }
        for it in recents_items(app, paths)? {
            sub.append(it.as_ref())?;
        }
        Ok(())
    }

    fn build(app: &AppHandle) -> tauri::Result<(Menu<Wry>, Submenu<Wry>)> {
        let recents = Submenu::with_id(app, "file.openRecent", tr("Open Recent"), true)?;
        let p = |f: fn(&AppHandle, Option<&str>) -> tauri::Result<PredefinedMenuItem<Wry>>,
                 en: &str| f(app, Some(&tr(en)));
        let paths = RECENTS.lock().unwrap_or_else(|e| e.into_inner()).clone();
        fill_recents(app, &recents, &paths)?;

        let app_menu = SubmenuBuilder::new(app, "SkitchCraft").item(&item(
            app,
            "app.about",
            "About SkitchCraft",
            None,
        )?);
        let app_menu = if crate::cloud_switch::ENABLED {
            app_menu.item(&item(
                app,
                "app.aboutCloud",
                "About SkitchCraft Cloud",
                None,
            )?)
        } else {
            app_menu
        };
        // The Mac App Store build has no updater (docs/app-store.md).
        #[cfg(feature = "updater")]
        let app_menu = app_menu.item(&item(
            app,
            "app.checkUpdates",
            "Check for Updates\u{2026}",
            None,
        )?);
        let app_menu = app_menu
            .separator()
            .item(&item(
                app,
                "app.settings",
                "Settings\u{2026}",
                Some("CmdOrCtrl+,"),
            )?)
            .separator()
            .item(&p(PredefinedMenuItem::services, "Services")?)
            .separator()
            .item(&p(PredefinedMenuItem::hide, "Hide SkitchCraft")?)
            .item(&p(PredefinedMenuItem::hide_others, "Hide Others")?)
            .item(&p(PredefinedMenuItem::show_all, "Show All")?)
            .separator()
            .item(&p(PredefinedMenuItem::quit, "Quit SkitchCraft")?)
            .build()?;

        let file = SubmenuBuilder::new(app, tr("File"))
            .item(&item(
                app,
                "file.newWindow",
                "New Window",
                Some("CmdOrCtrl+N"),
            )?)
            .item(&item(
                app,
                "file.open",
                "Open\u{2026}",
                Some("CmdOrCtrl+O"),
            )?)
            .item(&item(
                app,
                "file.openFolder",
                "Open Folder\u{2026}",
                Some("CmdOrCtrl+Shift+O"),
            )?)
            .item(&recents)
            .item(&item(
                app,
                "file.newFromClipboard",
                "New from Clipboard",
                None,
            )?)
            .separator()
            .item(&item(
                app,
                "file.close",
                "Close Image",
                Some("CmdOrCtrl+W"),
            )?)
            .item(&item(
                app,
                "file.closeWindow",
                "Close Window",
                Some("CmdOrCtrl+Shift+W"),
            )?)
            .item(&item(app, "file.save", "Save", Some("CmdOrCtrl+S"))?)
            .item(&item(
                app,
                "file.saveAs",
                "Save As\u{2026}",
                Some("CmdOrCtrl+Shift+S"),
            )?)
            .item(&item(
                app,
                "file.export",
                "Export\u{2026}",
                Some("CmdOrCtrl+Shift+E"),
            )?)
            .item(&item(
                app,
                "file.saveDocument",
                "Save Editable Document\u{2026}",
                Some("CmdOrCtrl+Alt+S"),
            )?)
            .item(&item(
                app,
                "file.pin",
                "Pin to Screen",
                Some("CmdOrCtrl+Shift+P"),
            )?);
        let file = if crate::cloud_switch::ENABLED {
            file.separator()
                .item(&item(
                    app,
                    "file.shareLink",
                    "Share Link",
                    Some("CmdOrCtrl+Shift+U"),
                )?)
                .item(&item(
                    app,
                    "file.shareLinkPicture",
                    "Share Link (Picture Only)",
                    None,
                )?)
                .item(&item(
                    app,
                    "file.shareLinkFull",
                    "Share Link with Editable Copy",
                    None,
                )?)
                .item(&item(
                    app,
                    "file.sharedLinks",
                    "Cloud Library\u{2026}",
                    None,
                )?)
        } else {
            file
        };
        let file = file
            .separator()
            .item(&item(app, "view.compare", "Compare With\u{2026}", None)?)
            .build()?;

        let edit = SubmenuBuilder::new(app, tr("Edit"))
            .item(&item(app, "edit.undo", "Undo", Some("CmdOrCtrl+Z"))?)
            .item(&item(app, "edit.redo", "Redo", Some("CmdOrCtrl+Shift+Z"))?)
            .separator()
            .item(&p(PredefinedMenuItem::cut, "Cut")?)
            .item(&p(PredefinedMenuItem::copy, "Copy")?)
            .item(&p(PredefinedMenuItem::paste, "Paste")?)
            .item(&item(
                app,
                "edit.pasteReplace",
                "Paste and Replace Image",
                Some("CmdOrCtrl+Shift+V"),
            )?)
            .item(&p(PredefinedMenuItem::select_all, "Select All")?)
            .separator()
            .item(&item(
                app,
                "arrange.duplicate",
                "Duplicate",
                Some("CmdOrCtrl+D"),
            )?)
            .item(&item(app, "edit.clear", "Clear Annotations", None)?)
            .separator()
            // PDF text: Find Next / Previous answer to Cmd+G / Shift+Cmd+G (Grid moved to Cmd+J)
            .item(&item(
                app,
                "edit.find",
                "Find\u{2026}",
                Some("CmdOrCtrl+F"),
            )?)
            .item(&item(
                app,
                "edit.findNext",
                "Find Next",
                Some("CmdOrCtrl+G"),
            )?)
            .item(&item(
                app,
                "edit.findPrevious",
                "Find Previous",
                Some("CmdOrCtrl+Shift+G"),
            )?)
            .separator()
            .item(&item(
                app,
                "window.history",
                "Action History",
                Some("CmdOrCtrl+Y"),
            )?)
            .build()?;

        let view = SubmenuBuilder::new(app, tr("View"))
            .item(&item(app, "view.zoomIn", "Zoom In", Some("CmdOrCtrl+="))?)
            .item(&item(app, "view.zoomOut", "Zoom Out", Some("CmdOrCtrl+-"))?)
            .item(&item(
                app,
                "view.actual",
                "Actual Size",
                Some("CmdOrCtrl+1"),
            )?)
            .item(&item(app, "view.fit", "Zoom to Fit", Some("CmdOrCtrl+0"))?)
            .separator()
            // PDF pages (Option+Down / Option+Up and PageDown / PageUp are handled by the page itself)
            .item(&item(app, "view.nextPage", "Next Page", None)?)
            .item(&item(app, "view.prevPage", "Previous Page", None)?)
            .item(&item(app, "view.goToPage", "Go to Page\u{2026}", None)?)
            .separator()
            .item(&item(app, "view.grid", "Grid", Some("CmdOrCtrl+J"))?)
            .item(&item(
                app,
                "view.inspector",
                "Inspector",
                Some("CmdOrCtrl+I"),
            )?)
            .separator()
            .item(&item(app, "panel.filmstrip", "Filmstrip", None)?)
            .item(&item(app, "panel.stickers", "Stickers", None)?)
            .build()?;

        let mut image = SubmenuBuilder::new(app, tr("Image"));
        for (id, title, accel) in IMAGE_ITEMS {
            image = image.item(&item(app, &format!("image.{id}"), title, *accel)?);
        }
        let image = image.build()?;

        // both labels are listed for translation, whichever is shown now
        let asks = screen_asks(app);
        SCREEN_ASKS.store(asks, Ordering::Relaxed);
        let record_screen = if asks {
            "Record screen\u{2026}"
        } else {
            "Record screen"
        };
        tr(if asks {
            "Record screen"
        } else {
            "Record screen\u{2026}"
        });
        let capture = SubmenuBuilder::new(app, tr("Capture"))
            .item(&item(app, "capture.region", "Region\u{2026}", None)?)
            .item(&item(app, "capture.window", "Window\u{2026}", None)?)
            .item(&item(app, "capture.screen", "Screen", None)?)
            .item(&item(app, "capture.timed", "Timed capture\u{2026}", None)?)
            // the same choices as the capture button of the top bar
            .separator()
            .item(&item(app, "record.region", "Record region\u{2026}", None)?)
            .item(&item(
                app,
                "record.window",
                "Record a window\u{2026}",
                None,
            )?)
            .item(&item(app, "record.screen", record_screen, None)?)
            .build()?;

        // Share: SkitchCraft Cloud (the File menu's share link items, under their own ids: `MENU_ALIASES` in
        // `app/src/platform/menuRouting.ts`; the shortcuts stay on the File menu's), then the system's services that take
        // a picture (as in Skitch), then the desktop picture
        let mut share = SubmenuBuilder::new(app, tr("Share"));
        if crate::cloud_switch::ENABLED {
            share = share
                .item(&item(app, "share.@link", "Share Link", None)?)
                .item(&item(
                    app,
                    "share.@linkPicture",
                    "Share Link (Picture Only)",
                    None,
                )?)
                .item(&item(
                    app,
                    "share.@linkFull",
                    "Share Link with Editable Copy",
                    None,
                )?)
                .item(&item(
                    app,
                    "share.@sharedLinks",
                    "Cloud Library\u{2026}",
                    None,
                )?)
                .separator();
        }
        let services = crate::share::services();
        for s in &services {
            // Mail gets the usual shortcut
            let accel = s.title.contains("Mail").then_some("CmdOrCtrl+Shift+M");
            let icon = s
                .icon
                .clone()
                .map(|(rgba, w, h)| tauri::image::Image::new_owned(rgba, w, h));
            share = share.item(&tauri::menu::IconMenuItem::with_id(
                app,
                format!("share.{}", s.title),
                &s.title,
                true,
                icon,
                accel,
            )?);
        }
        if !services.is_empty() {
            share = share.separator();
        }
        let share = share
            .item(&tauri::menu::IconMenuItem::with_id_and_native_icon(
                app,
                "share.@desktop",
                tr("Set Desktop Picture"),
                true,
                Some(tauri::menu::NativeIcon::Computer),
                None::<&str>,
            )?)
            .build()?;

        let window = SubmenuBuilder::new(app, tr("Window"))
            .item(&p(PredefinedMenuItem::minimize, "Minimize")?)
            .item(&item(app, "window.fill", "Zoom", None)?)
            .item(&item(app, "window.center", "Center", None)?)
            .separator()
            .item(&item(
                app,
                "window.fullscreen",
                "Enter Full Screen",
                Some("Ctrl+CmdOrCtrl+F"),
            )?)
            .separator()
            .item(&item(
                app,
                "window.notifications",
                "Notifications",
                Some("CmdOrCtrl+Alt+N"),
            )?)
            .item(&item(app, "window.history", "Action History", None)?)
            .separator()
            .item(&p(
                PredefinedMenuItem::bring_all_to_front,
                "Bring All to Front",
            )?)
            .build()?;

        let help = SubmenuBuilder::new(app, tr("Help"))
            .item(&item(
                app,
                "help.shortcuts",
                "Keyboard Shortcuts",
                Some("CmdOrCtrl+/"),
            )?)
            .item(&item(app, "help.releaseNotes", "Release Notes", None)?)
            .separator()
            .item(&item(app, "help.feedback", "Send Feedback\u{2026}", None)?)
            .item(&item(
                app,
                "help.survey",
                "Take the Beta Survey\u{2026}",
                None,
            )?)
            .item(&item(
                app,
                "help.rate",
                crate::store_review::RATE_MENU_LABEL,
                None,
            )?)
            .separator()
            .item(&item(app, "app.about", "About SkitchCraft", None)?);
        let help = if crate::cloud_switch::ENABLED {
            help.item(&item(
                app,
                "app.aboutCloud",
                "About SkitchCraft Cloud",
                None,
            )?)
        } else {
            help
        };
        let help = help.build()?;

        let menu = Menu::with_items(
            app,
            &[
                &app_menu, &file, &edit, &view, &image, &capture, &share, &window, &help,
            ],
        )?;
        window.set_as_windows_menu_for_nsapp()?;
        help.set_as_help_menu_for_nsapp()?;
        Ok((menu, recents))
    }

    /// Called once from `lib.rs` setup: builds and installs the menu.
    pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
        let handle = app.handle().clone();
        let (menu, recents) = build(&handle)?;
        app.manage(RecentsMenu(Mutex::new(recents)));
        app.set_menu(menu)?;
        app.on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if !is_command_id(id) {
                return;
            }
            // ⌘Z / ⇧⌘Z while drawing on a recording undo the drawing, not a hidden workspace
            if crate::record::studio_menu_command(app, id) {
                return;
            }
            // a pinned picture has the keyboard: Close and Save are its own, not a workspace's behind it
            if crate::pin::menu_command(app, id) {
                return;
            }
            if let Some(w) = crate::windows::focused_window(app) {
                let _ = app.emit_to(w.label(), "menu-command", json!({ "id": id }));
            }
        });
        Ok(())
    }

    /// Builds the whole menu again (labels in another language) and installs it.
    pub fn rebuild(app: &AppHandle) {
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || match build(&app2) {
            Ok((menu, recents)) => {
                if let Some(state) = app2.try_state::<RecentsMenu>() {
                    *state.0.lock().unwrap_or_else(|e| e.into_inner()) = recents;
                }
                if let Err(e) = app2.set_menu(menu) {
                    log::warn!("could not install the menu: {e}");
                }
            }
            Err(e) => log::warn!("could not build the menu: {e}"),
        });
    }

    /// Rebuilds File ▸ Open Recent from `paths` (newest first).
    pub fn set_recents(app: &AppHandle, paths: &[String]) {
        remember_recents(paths);
        let Some(state) = app.try_state::<RecentsMenu>() else {
            return;
        };
        let sub = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if let Err(e) = fill_recents(app, &sub, paths) {
            log::warn!("could not update Open Recent: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_ids_are_forwarded_and_predefined_are_not() {
        assert!(is_command_id("file.save"));
        assert!(is_command_id("recent./tmp/a.png"));
        assert!(is_command_id("image.rotateAngle"));
        for id in ["view.grid", "view.inspector", "view.compare"] {
            assert!(is_command_id(id), "{id}");
        }
        assert!(!is_command_id("1234"));
        assert!(!is_command_id(""));
    }

    #[test]
    fn image_items_cover_every_command_once() {
        let mut ids: Vec<_> = IMAGE_ITEMS.iter().map(|i| i.0).collect();
        ids.sort_unstable();
        let n = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), n);
        for want in [
            "rotateAngle",
            "resize",
            "adjust",
            "rotateLeft",
            "flipVertical",
        ] {
            assert!(ids.contains(&want), "{want}");
        }
    }
}
