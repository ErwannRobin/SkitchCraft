//! Visual Workspace Phase 0 prototype: Tauri shell wiring vw-engine, vw-annotate, vw-folder.

mod commands;
mod error;
mod protocol;
mod state;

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

/// Builds and runs the application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state = Arc::new(AppState::new(state::budget_bytes_from_env()));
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
            commands::engine_stats,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Visual Workspace");
}
