//! SkitchCraft Phase 0 prototype: Tauri shell wiring sc-engine, sc-annotate, sc-folder.

/// A sample answer of a later SkitchCraft Cloud (issue #287, 5.4): `site/test/contract/future/<name>.json`, read by these
/// tests and by the TypeScript ones (`cloud.test.ts`), so both readers of the app read the same samples. Gives the
/// whole file (`about`, `answer`, and what the sample needs besides).
#[cfg(test)]
macro_rules! future_sample {
    ($name:literal) => {
        serde_json::from_str::<serde_json::Value>(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../site/test/contract/future/",
            $name,
            ".json"
        )))
        .expect("a future sample is JSON")
    };
}

mod bookmarks;
mod capture;
mod cloud;
mod cloud_account;
mod cloud_library;
mod cloud_switch;
mod cloud_upload;
mod commands;
mod deep_link;
mod error;
mod files;
mod library;
mod menu;
mod open_panel;
mod pdf_text;
mod pin;
mod protocol;
mod publish;
mod record;
mod record_extras;
mod scroll;
mod selftest;
mod session;
mod share;
mod shortcuts;
mod shutter;
mod startup;
mod state;
mod store_review;
mod support;
mod tls;
mod tray;
mod window_size;
mod windows;

use std::ffi::OsString;
use std::path::Path;
use std::sync::Arc;

use tauri::Manager;
use tauri::http::Response;

use protocol::{Reply, ThumbPool};
use state::AppState;

const THUMB_CACHE_BYTES: u64 = 512 * 1024 * 1024;

fn into_response(r: Reply) -> Response<Vec<u8>> {
    Response::builder()
        .status(r.status)
        .header("Content-Type", r.content_type)
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "no-store")
        .body(r.body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// A `file:` URL as a path (desktop files that also take links pass `%U`, so a file manager may give URLs); any other
/// argument as it is.
fn local_path(arg: OsString) -> OsString {
    match arg.to_str() {
        Some(text) if text.starts_with("file:") => reqwest::Url::parse(text)
            .ok()
            .and_then(|u| u.to_file_path().ok())
            .map_or(arg, std::path::PathBuf::into_os_string),
        _ => arg,
    }
}

/// Paths from the command line that name an existing file or folder, as absolute UTF-8 strings.
///
/// The first item is argv[0] and is skipped. `file:` URLs are read as paths. Missing paths, paths that cannot be
/// canonicalized, and non-UTF-8 values are dropped.
pub fn initial_paths_from_args(args: impl IntoIterator<Item = OsString>) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .map(local_path)
        .filter(|arg| {
            let p = Path::new(arg);
            p.is_file() || p.is_dir()
        })
        .filter_map(|arg| dunce::canonicalize(Path::new(&arg)).ok())
        .filter_map(|p| p.into_os_string().into_string().ok())
        .collect()
}

/// Deletes what earlier runs left (old recovery snapshots, temp folders of edits) and the thumbnails over the cache's
/// limit, on a thread of its own: nothing at start needs it, and the temp folder can hold thousands of entries. Called
/// once the window shows. A second launch never gets here (the single-instance plugin ends it before `setup`), and
/// quitting in the middle is harmless: the next run deletes the rest.
fn start_cleanup(app: tauri::AppHandle) {
    let cleanup = move || {
        let started = std::time::Instant::now();
        session::purge_recovery(&app);
        sc_engine::ImageStore::purge_stale_temp_dirs();
        if let Some(thumbs) = app.state::<Arc<AppState>>().thumbs.get() {
            let _ = thumbs.prune();
        }
        log::info!("cleanup took {} ms", started.elapsed().as_millis());
    };
    let thread = std::thread::Builder::new().name("cleanup".into());
    if let Err(e) = thread.spawn(cleanup) {
        log::warn!("no cleanup: {e}");
    }
}

/// Builds and runs the application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    startup::begin();
    // First: the updater and SkitchCraft Cloud build TLS clients with this provider, and panic without one (tls.rs).
    tls::install_provider();
    let state = Arc::new(AppState::new(state::budget_bytes_from_env()));
    let exit_state = state.clone();
    *state
        .initial_paths
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = initial_paths_from_args(std::env::args_os());
    selftest::start_watchdog();
    let proto_state = state.clone();
    let pool = Arc::new(ThumbPool::new());

    let builder = tauri::Builder::default();
    // Must be the first plugin (tauri-plugin-single-instance docs).
    #[cfg(desktop)]
    let builder = builder.plugin(windows::single_instance_plugin());
    let builder = builder.plugin(support::log_plugin());
    // skitchcraft:// links (deep_link.rs): the scheme comes from `plugins.deep-link` of tauri.conf.json
    let builder = builder.plugin(tauri_plugin_deep_link::init());
    // The Mac App Store build has no updater (docs/app-store.md).
    #[cfg(feature = "updater")]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    // launch at login; not in the Mac App Store build (docs/app-store.md)
    #[cfg(feature = "autostart")]
    let builder = builder.plugin(tray::autostart_plugin());
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init())
        .manage(state.clone())
        .manage(windows::WindowsState::default())
        .manage(window_size::WindowSize::default())
        .manage(deep_link::DeepLinkState::default())
        .manage(support::PendingUpdate::default())
        .manage(pin::Pins::default())
        .on_window_event(windows::on_window_event)
        .register_asynchronous_uri_scheme_protocol("sc", move |ctx, request, responder| {
            let path = request.uri().path().to_owned();
            // a pinned picture, for its own window
            if pin::is_pin_path(&path) {
                let (app, asker) = (ctx.app_handle().clone(), ctx.webview_label().to_owned());
                tauri::async_runtime::spawn_blocking(move || {
                    responder.respond(into_response(pin::reply(&app, &path, &asker)))
                });
                return;
            }
            let st = proto_state.clone();
            let job = move || responder.respond(into_response(protocol::route(&st, &path)));
            if protocol::is_thumb_path(request.uri().path()) {
                pool.execute(job);
            } else {
                tauri::async_runtime::spawn_blocking(job);
            }
        })
        .setup(move |app| {
            // the webview of the main window exists by now (not on Linux, see below)
            startup::log_step("setup begins");
            support::setup(app);
            // Linux: whether the window may be transparent is known only now (it needs GTK)
            #[cfg(target_os = "linux")]
            windows::create_main_window(app)?;
            selftest::focus_main_window(app.handle());
            let dir = app.path().app_cache_dir()?.join("thumbs");
            match sc_folder::ThumbCache::open(dir, THUMB_CACHE_BYTES) {
                Ok(cache) => {
                    let _ = state.thumbs.set(cache);
                }
                Err(e) => log::warn!("thumbnail cache disabled: {e}"),
            }
            let st = state.clone();
            std::thread::spawn(move || {
                st.fonts();
            });
            // Module setup hooks (docs/p0-completion.md). Session first: others read preferences.
            session::setup(app)?;
            menu::setup(app)?;
            shortcuts::setup(app)?;
            capture::setup(app)?;
            record::setup(app)?;
            scroll::setup(app)?;
            files::setup(app)?;
            windows::setup(app)?;
            // last: the first window shows (its size is known now), then the menu icon, which lists the capture modes and
            // shortcuts
            tray::setup(app)?;
            start_cleanup(app.handle().clone());
            // a skitchcraft:// link that started the app (Windows, Linux; macOS gives it as an `Opened` event)
            deep_link::register_appimage(app);
            deep_link::handle_args(app.handle(), std::env::args());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_image,
            commands::close_image,
            commands::register_native_emoji,
            commands::prepare_drag,
            pin::pin_to_screen,
            pin::pin_info,
            pin::pin_copy,
            pin::pin_save,
            pin::pin_every_desktop,
            commands::feedback_image,
            publish::cloud_publish,
            publish::cloud_preview,
            publish::cloud_upload_document,
            cloud_upload::cloud_cancel_upload,
            publish::cloud_list,
            publish::cloud_list_page,
            publish::cloud_rename,
            publish::cloud_delete,
            publish::cloud_open_document,
            publish::cloud_set_language,
            deep_link::take_cloud_links,
            deep_link::cloud_open_in_new_window,
            cloud_library::cloud_library_folders,
            cloud_library::cloud_folder_create,
            cloud_library::cloud_folder_rename,
            cloud_library::cloud_folder_move,
            cloud_library::cloud_folder_delete,
            cloud_library::cloud_library_tags,
            cloud_library::cloud_tag_update,
            cloud_library::cloud_tag_delete,
            cloud_library::cloud_update_picture,
            cloud_library::cloud_batch,
            cloud_account::cloud_account,
            cloud_account::cloud_config,
            cloud_account::cloud_sign_in,
            cloud_account::cloud_sign_in_status,
            cloud_account::cloud_sign_in_cancel,
            cloud_account::cloud_sign_in_code,
            cloud_account::cloud_delete_account,
            cloud_account::cloud_sign_out,
            cloud_account::cloud_devices,
            cloud_account::cloud_device_sign_out,
            cloud_account::cloud_billing_page,
            cloud_account::cloud_web_link,
            commands::probe_media,
            commands::open_media,
            commands::save_media,
            commands::prepare_media_drag,
            commands::export_animated,
            commands::prepare_animated_drag,
            commands::transform_animation,
            commands::load_animation,
            commands::edit_animation,
            commands::trim_video,
            commands::reveal_in_folder,
            commands::save_document,
            commands::open_document,
            commands::read_pdf,
            commands::write_pdf_page,
            commands::export_pdf,
            commands::prepare_pdf_drag,
            commands::recognize_text,
            commands::detect_faces,
            commands::read_codes,
            windows::set_window_frame,
            windows::toggle_fill_screen,
            windows::toggle_full_screen,
            windows::center_window,
            windows::set_drag_faded,
            windows::window_transparent,
            share::share_file,
            open_panel::pick_open_paths,
            open_panel::pick_folder_access,
            share::share_services,
            cloud::cloud_folders,
            share::set_desktop_picture,
            commands::open_url,
            commands::fork_document,
            menu::set_menu_labels,
            menu::menu_strings,
            windows::window_frame,
            commands::list_folder,
            commands::preload_images,
            commands::export_flattened,
            commands::copy_flattened,
            commands::engine_stats,
            commands::edit_image,
            commands::edit_layer,
            commands::detect_document,
            commands::content_bounds,
            commands::edit_capabilities,
            commands::cancel_edit,
            library::image_metadata,
            capture::capture_capabilities,
            capture::capture_permission,
            capture::request_capture_permission,
            capture::open_capture_settings,
            capture::capture_screen,
            capture::capture_app_window,
            capture::sizable_windows,
            capture::capture_window_at_size,
            capture::capture_scrolling,
            scroll::scroll_capture_done,
            scroll::scroll_capture_info,
            capture::request_resize_access,
            capture::cancel_capture,
            capture::paste_image,
            capture::clipboard_image_layer,
            capture::clipboard_files,
            commands::image_file_layer,
            record::record_screen,
            record::record_region_picked,
            record::record_screen_picked,
            record::stop_recording,
            record::pause_recording,
            record::record_status,
            record::cancel_recording,
            record::record_setup,
            capture::capture_setup,
            record::studio_info,
            record::studio_camera,
            record::studio_draw,
            record::studio_blur,
            record::studio_drawings,
            record::studio_camera_picture,
            record::studio_camera_full,
            record::studio_audio,
            record::studio_system_audio,
            record::studio_audio_inputs,
            record::studio_audio_input,
            record::studio_pointer,
            record::record_windows,
            record::region_offer,
            record::capture_region_again,
            record::region_moved,
            record::region_escape,
            record::region_switch,
            record::region_dragging,
            commands::estimate_export,
            commands::region_image,
            commands::copy_region,
            commands::write_clipboard_text,
            commands::read_clipboard_text,
            commands::new_blank_document,
            shortcuts::capture_shortcuts,
            shortcuts::set_capture_shortcuts,
            tray::tray_settings,
            tray::set_tray_settings,
            session::recent_list,
            session::recent_add,
            session::recent_clear,
            session::pref_get,
            session::pref_set,
            session::set_save_folder,
            session::shared_link_get,
            session::shared_link_set,
            session::shared_link_views,
            session::shared_link_forget,
            session::recovery_begin,
            session::recovery_save,
            session::recovery_list,
            session::recovery_restore,
            session::recovery_discard,
            session::recovery_release,
            files::list_paths,
            files::file_stat,
            files::save_folder_target,
            files::watch_paths,
            windows::take_initial_paths,
            windows::ui_ready,
            windows::new_window,
            windows::set_window_dirty,
            windows::confirm_quit,
            selftest::selftest_enabled,
            selftest::selftest_report,
            support::diagnostics,
            support::take_crash_report,
            support::log_path,
            support::log_ui_error,
            support::site_check,
            support::update_supported,
            support::update_check,
            support::update_install,
            store_review::distribution_channel,
            store_review::request_store_review,
        ])
        .build(tauri::generate_context!())
        .expect("error while building SkitchCraft")
        .run(move |app, event| {
            windows::on_run_event(app, &event);
            // `process::exit` skips destructors: delete derived (edited) temp files here.
            if let tauri::RunEvent::Exit = event {
                exit_state.store.remove_derived_files();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initial_paths_keep_existing_files_and_skip_argv0_and_missing() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("photo.jpg");
        std::fs::write(&file, b"x").unwrap();
        let missing = dir.path().join("nope.jpg");

        let args = [
            OsString::from("skitchcraft.exe"),
            file.clone().into_os_string(),
            missing.into_os_string(),
            dir.path().as_os_str().to_owned(),
        ];
        let got = initial_paths_from_args(args);

        let want_file = dunce::canonicalize(&file)
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let want_dir = dunce::canonicalize(dir.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert_eq!(got, vec![want_file, want_dir]);
    }

    #[test]
    fn argv0_is_never_a_path() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.png");
        std::fs::write(&file, b"x").unwrap();
        let got = initial_paths_from_args([file.clone().into_os_string()]);
        assert!(got.is_empty());
    }

    #[test]
    fn file_urls_are_read_as_paths_and_links_are_not_paths() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("with space.png");
        std::fs::write(&file, b"x").unwrap();
        let url = reqwest::Url::from_file_path(&file).unwrap();
        let got = initial_paths_from_args([
            OsString::from("app"),
            OsString::from(url.as_str()),
            OsString::from("skitchcraft://cloud/account"),
            OsString::from("file:///no/such/file.png"),
        ]);
        let want = dunce::canonicalize(&file)
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert_eq!(got, vec![want]);
    }

    #[cfg(unix)]
    #[test]
    fn non_utf8_args_are_skipped() {
        use std::os::unix::ffi::OsStringExt;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("b.png");
        std::fs::write(&file, b"x").unwrap();
        let bad = OsString::from_vec(vec![0xff, 0xfe]);
        let got =
            initial_paths_from_args([OsString::from("app"), bad, file.clone().into_os_string()]);
        assert_eq!(got.len(), 1);
    }
}
