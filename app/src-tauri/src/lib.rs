//! Visual Workspace Phase 0 prototype: Tauri shell wiring vw-engine, vw-annotate, vw-folder.

mod commands;
mod error;
mod protocol;
mod selftest;
mod state;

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

/// Paths from the command line that name an existing file or folder, as absolute UTF-8 strings.
///
/// The first item is argv[0] and is skipped. Missing paths, paths that cannot be
/// canonicalized, and non-UTF-8 values are dropped.
pub fn initial_paths_from_args(args: impl IntoIterator<Item = OsString>) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|arg| {
            let p = Path::new(arg);
            p.is_file() || p.is_dir()
        })
        .filter_map(|arg| dunce::canonicalize(Path::new(&arg)).ok())
        .filter_map(|p| p.into_os_string().into_string().ok())
        .collect()
}

/// Builds and runs the application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    vw_engine::ImageStore::purge_stale_temp_dirs();
    let state = Arc::new(AppState::new(state::budget_bytes_from_env()));
    let exit_state = state.clone();
    *state
        .initial_paths
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = initial_paths_from_args(std::env::args_os());
    selftest::start_watchdog();
    let proto_state = state.clone();
    let pool = Arc::new(ThumbPool::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state.clone())
        .register_asynchronous_uri_scheme_protocol("vw", move |_ctx, request, responder| {
            let path = request.uri().path().to_owned();
            let st = proto_state.clone();
            let job = move || responder.respond(into_response(protocol::route(&st, &path)));
            if protocol::is_thumb_path(request.uri().path()) {
                pool.execute(job);
            } else {
                tauri::async_runtime::spawn_blocking(job);
            }
        })
        .setup(move |app| {
            selftest::focus_main_window(app.handle());
            let dir = app.path().app_cache_dir()?.join("thumbs");
            match vw_folder::ThumbCache::open(dir, THUMB_CACHE_BYTES) {
                Ok(cache) => {
                    let _ = state.thumbs.set(cache);
                    let st = state.clone();
                    std::thread::spawn(move || {
                        if let Some(c) = st.thumbs.get() {
                            let _ = c.prune();
                        }
                    });
                }
                Err(e) => eprintln!("thumbnail cache disabled: {e}"),
            }
            let st = state.clone();
            std::thread::spawn(move || {
                st.fonts();
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_image,
            commands::close_image,
            commands::list_folder,
            commands::preload_images,
            commands::export_flattened,
            commands::copy_flattened,
            commands::engine_stats,
            commands::edit_image,
            commands::detect_document,
            commands::edit_capabilities,
            commands::cancel_edit,
            commands::take_initial_paths,
            selftest::selftest_enabled,
            selftest::selftest_report,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Visual Workspace")
        .run(move |_, event| {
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
            OsString::from("vw-app.exe"),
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
