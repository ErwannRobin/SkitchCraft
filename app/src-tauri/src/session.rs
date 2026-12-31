//! Recent files, preferences and crash recovery (PRD §9.6, §10). Owner: session agent.
//! Contract: `docs/p0-completion.md`, sections "sc-db" and "Commands: session".

use std::collections::HashMap;
use std::fs::File;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, Once};

use sc_db::{
    Db, Manifest, ManifestItem, RecentEntry, RecoveryRow, RecoveryStore, StoredImage,
    image_file_name, now_ms,
};
use sc_engine::{ImageSummary, Raster};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::commands::{Shared, blocking};
use crate::error::CmdError;

/// Recovery snapshots older than this are deleted once per run, after the start (PRD §9.6).
const RECOVERY_MAX_AGE_MS: u64 = 30 * 24 * 3600 * 1000;
/// Unsaved sessions offered at startup; older orphans are deleted, since nothing could reach them any more.
const RECOVERY_LISTED: usize = 10;
/// Default number of recents returned by `recent_list`.
const DEFAULT_RECENT_LIMIT: u32 = 50;

/// `RecentFile` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    pub path: String,
    pub file_name: String,
    pub last_opened_ms: u64,
    pub file_type: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub exists: bool,
}

/// `RecoveryItem` in the contract (UI → Rust). `annotations` and `crop` are stored verbatim.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryItem {
    pub key: String,
    pub source_path: Option<String>,
    pub file_name: String,
    pub annotations: Value,
    pub crop: Value,
    /// The document's backdrop, stored verbatim (null: none).
    #[serde(default)]
    pub backdrop: Value,
    pub image_doc_id: Option<u64>,
    pub source_modified_ms: Option<u64>,
    pub source_size: Option<u64>,
}

/// One item of `RecoverySession` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryItemInfo {
    pub key: String,
    pub source_path: Option<String>,
    pub file_name: String,
    pub annotation_count: usize,
    pub edited: bool,
    pub source_missing: bool,
    pub source_changed: bool,
}

/// `RecoverySession` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverySession {
    pub id: String,
    pub created_ms: u64,
    pub updated_ms: u64,
    pub items: Vec<RecoveryItemInfo>,
}

/// `RecoveredItem` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredItem {
    pub key: String,
    pub source_path: Option<String>,
    pub file_name: String,
    pub annotations: Value,
    pub crop: Value,
    pub backdrop: Value,
    pub image: Option<ImageSummary>,
    pub source_changed: bool,
}

/// Database and snapshot store; present only when `setup` succeeded.
struct Inner {
    db: Db,
    store: RecoveryStore,
    /// Owner locks of this process's sessions (`owner.lock`, held while the session exists). The mutex also
    /// serializes saves and deletes: a manifest write prunes images that a concurrent save may just have added.
    owned: Mutex<HashMap<String, File>>,
    /// The cleanup of old snapshots, done once per run (`purge_once`).
    purged: Once,
}

type Owned = HashMap<String, File>;

impl Inner {
    fn lock_owned(&self) -> MutexGuard<'_, Owned> {
        self.owned.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Deletes the snapshots that are too old and the rows without one, the first time only. Two callers: the cleanup
    /// after the start, and the list of unsaved sessions, which does it itself or waits until it is done, so that a
    /// session being deleted is never offered.
    fn purge_once(&self) {
        self.purged.call_once(|| self.purge(now_ms()));
    }

    fn purge(&self, now: u64) {
        // no save or delete meanwhile (sessions of this run)
        let _owned = self.lock_owned();
        for id in &self.store.purge_older_than(RECOVERY_MAX_AGE_MS, now) {
            let _ = self.db.recovery_delete(id);
        }
        // Rows whose snapshot directory is gone are stale.
        for row in self.db.recovery_list().unwrap_or_default() {
            if !Path::new(&row.recovery_path).exists() {
                let _ = self.db.recovery_delete(&row.id);
            }
        }
    }

    /// Deletes a session: releases our owner lock first (Windows cannot delete an open file), then the
    /// directory and the row.
    fn delete_session(&self, owned: &mut Owned, id: &str) -> Result<(), CmdError> {
        owned.remove(id);
        self.store.delete_session(id).map_err(db_err)?;
        self.db.recovery_delete(id).map_err(db_err)
    }
}

/// Managed state. `None` inside when the database could not be opened (commands report `unavailable`).
pub struct SessionState(Option<Arc<Inner>>);

impl SessionState {
    fn require(&self) -> Result<Arc<Inner>, CmdError> {
        self.0.clone().ok_or_else(unavailable)
    }
}

fn unavailable() -> CmdError {
    CmdError::new("unavailable", "session storage is unavailable")
}

fn db_err(e: sc_db::DbError) -> CmdError {
    match e {
        sc_db::DbError::Io(e) => e.into(),
        sc_db::DbError::Invalid(m) => CmdError::invalid(m),
        other => CmdError::new("io", other.to_string()),
    }
}

fn open_inner(app: &tauri::App) -> Result<Inner, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("no app data directory: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let db = Db::open(&dir.join("workspace.db")).map_err(|e| e.to_string())?;
    let store = RecoveryStore::new(dir.join("recovery"));
    Ok(Inner {
        db,
        store,
        owned: Mutex::new(HashMap::new()),
        purged: Once::new(),
    })
}

/// Called once from `lib.rs` setup: opens the database (app data dir) and manages the session state.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let inner = match open_inner(app) {
        Ok(inner) => Some(Arc::new(inner)),
        Err(e) => {
            log::warn!("session storage unavailable: {e}");
            None
        }
    };
    // File ▸ Open Recent is built right after this setup; hand it the stored list.
    if let Some(inner) = &inner {
        // before anything reads a recent path: the sandbox only lets the app reach it through its bookmark
        crate::bookmarks::restore(&inner.db);
        crate::menu::set_recents(app.handle(), &menu_recents(inner));
    }
    app.manage(SessionState(inner));
    Ok(())
}

/// Newest recents shown in File ▸ Open Recent.
const MENU_RECENTS: usize = 10;

fn menu_recents(inner: &Inner) -> Vec<String> {
    inner
        .db
        .recent_list(MENU_RECENTS)
        .unwrap_or_default()
        .into_iter()
        .filter(|r| !crate::commands::is_pdf_page_picture(&r.path))
        .map(|r| r.path)
        .collect()
}

fn state_of(app: &AppHandle) -> Option<Arc<Inner>> {
    app.try_state::<SessionState>().and_then(|s| s.0.clone())
}

/// Deletes the old recovery snapshots (the cleanup thread of `lib.rs`).
pub fn purge_recovery(app: &AppHandle) {
    if let Some(inner) = state_of(app) {
        inner.purge_once();
    }
}

/// A preference value for other modules (shortcuts at startup). `None` when unset or the DB is unavailable.
pub fn pref_value(app: &AppHandle, key: &str) -> Option<Value> {
    state_of(app)?.db.pref_get(key).unwrap_or_else(|e| {
        log::warn!("cannot read preference {key}: {e}");
        None
    })
}

/// Stores a preference for other modules; errors are logged, not returned.
pub fn set_pref_value(app: &AppHandle, key: &str, value: Value) {
    match state_of(app) {
        Some(s) => {
            if let Err(e) = s.db.pref_set(key, &value) {
                log::warn!("cannot save preference {key}: {e}");
            }
        }
        None => log::warn!("cannot save preference {key}: session storage is unavailable"),
    }
}

/// Deletes every recovery session owned by this process (the user chose to quit and discard). Released sessions
/// (images closed earlier without saving) are no longer owned and stay.
pub fn discard_own_recovery(app: &AppHandle) {
    let Some(s) = state_of(app) else { return };
    let mut owned = s.lock_owned();
    let ids: Vec<String> = owned.keys().cloned().collect();
    for id in ids {
        if let Err(e) = s.delete_session(&mut owned, &id) {
            log::warn!("cannot delete recovery session {id}: {}", e.message);
        }
    }
    owned.clear();
}

// ---- pure helpers ----

/// `<pid>-<window label>-<unix ms>`; characters a directory name cannot hold become `_`.
fn make_session_id(pid: u32, label: &str, ms: u64) -> String {
    let label: String = label
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("{pid}-{label}-{ms}")
}

/// Splits a session id into pid, window label and creation time.
fn parse_session_id(id: &str) -> Option<(u32, String, u64)> {
    let (pid, rest) = id.split_once('-')?;
    let (label, ms) = rest.rsplit_once('-')?;
    Some((pid.parse().ok()?, label.to_string(), ms.parse().ok()?))
}

fn mtime_ms(m: &std::fs::Metadata) -> Option<u64> {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
}

/// `(missing, changed)` of an item's source file against the snapshot. Items without a source are both false.
fn source_state(item: &ManifestItem) -> (bool, bool) {
    let Some(path) = &item.source_path else {
        return (false, false);
    };
    let Ok(meta) = std::fs::metadata(path) else {
        return (true, false);
    };
    let size_differs = item.source_size.is_some_and(|s| s != meta.len());
    let mtime_differs = item
        .source_modified_ms
        .is_some_and(|t| mtime_ms(&meta) != Some(t));
    (false, size_differs || mtime_differs)
}

fn item_info(item: &ManifestItem) -> RecoveryItemInfo {
    let (source_missing, source_changed) = source_state(item);
    RecoveryItemInfo {
        key: item.key.clone(),
        source_path: item.source_path.clone(),
        file_name: item.file_name.clone(),
        annotation_count: item.annotations.as_array().map_or(0, Vec::len),
        edited: item.image_file.is_some(),
        source_missing,
        source_changed,
    }
}

fn session_info(m: &Manifest) -> RecoverySession {
    RecoverySession {
        id: m.session_id.clone(),
        created_ms: m.created_ms,
        updated_ms: m.updated_ms,
        items: m.items.iter().map(item_info).collect(),
    }
}

/// Pixels of a document: width, height, RGBA.
type Pixels = (u32, u32, Vec<u8>);

/// Writes a snapshot: stores new images, then the manifest and the DB row. Empty (or entirely unsaveable) items
/// delete the session. `fetch` supplies pixels for documents not yet stored in this session.
fn save_session(
    inner: &Inner,
    session_id: &str,
    items: Vec<RecoveryItem>,
    fetch: &dyn Fn(u64) -> Result<Pixels, CmdError>,
) -> Result<(), CmdError> {
    let pid = std::process::id();
    let window = match parse_session_id(session_id) {
        Some((p, window, _)) if p == pid => window,
        _ => return Err(CmdError::invalid("not a session of this process")),
    };
    let dir = inner.store.session_dir(session_id).map_err(db_err)?;
    let mut owned = inner.lock_owned();
    if !items.is_empty() && !owned.contains_key(session_id) {
        let lock = inner.store.acquire_owner_lock(session_id).map_err(db_err)?;
        owned.insert(session_id.to_string(), lock);
    }

    let mut manifest_items = Vec::with_capacity(items.len());
    for item in items {
        let mut image_file = None;
        if let Some(doc) = item.image_doc_id {
            if inner.store.has_image(session_id, doc) {
                image_file = Some(image_file_name(doc));
            } else {
                match fetch(doc).and_then(|(w, h, px)| {
                    inner
                        .store
                        .write_image(session_id, doc, w, h, &px)
                        .map_err(db_err)
                }) {
                    Ok(name) => image_file = Some(name),
                    Err(e) => {
                        // Saving a snapshot without its pixels would restore the wrong image.
                        log::warn!("recovery: skipping {:?}: {}", item.key, e.message);
                        continue;
                    }
                }
            }
        }
        manifest_items.push(ManifestItem {
            key: item.key,
            source_path: item.source_path,
            file_name: item.file_name,
            annotations: item.annotations,
            crop: item.crop,
            backdrop: item.backdrop,
            image_doc_id: item.image_doc_id,
            source_modified_ms: item.source_modified_ms,
            source_size: item.source_size,
            image_file,
        });
    }

    if manifest_items.is_empty() {
        return inner.delete_session(&mut owned, session_id);
    }

    let now = now_ms();
    let created_ms = inner
        .store
        .load_manifest(session_id)
        .map_or(now, |m| m.created_ms);
    let source_path = manifest_items.first().and_then(|i| i.source_path.clone());
    inner
        .store
        .save_manifest(&Manifest {
            version: sc_db::MANIFEST_VERSION,
            session_id: session_id.to_string(),
            pid,
            window,
            created_ms,
            updated_ms: now,
            items: manifest_items,
        })
        .map_err(db_err)?;
    inner
        .db
        .recovery_upsert(&RecoveryRow {
            id: session_id.to_string(),
            source_path,
            recovery_path: dir.to_string_lossy().into_owned(),
            created_ms,
            updated_ms: now,
        })
        .map_err(db_err)
}

/// Loads a session's items with their decoded images (None for items that use the source file as is).
/// Items whose image exceeds `max_pixels` are skipped with a warning.
fn load_session(
    inner: &Inner,
    session_id: &str,
    max_pixels: u64,
) -> Result<Vec<(ManifestItem, Option<StoredImage>)>, CmdError> {
    let manifest = inner.store.load_manifest(session_id).map_err(|e| match e {
        sc_db::DbError::Io(io) if io.kind() == std::io::ErrorKind::NotFound => {
            CmdError::new("not_found", "recovery session not found")
        }
        other => db_err(other),
    })?;
    let mut out = Vec::with_capacity(manifest.items.len());
    for item in manifest.items {
        let mut image = None;
        if let Some(file) = item.image_file.as_deref() {
            let (w, h) = inner.store.image_size(session_id, file).map_err(db_err)?;
            if u64::from(w) * u64::from(h) > max_pixels {
                log::warn!(
                    "recovery: skipping {:?}: image of {w}x{h} exceeds the pixel limit",
                    item.key
                );
                continue;
            }
            image = Some(inner.store.read_image(session_id, file).map_err(db_err)?);
        }
        out.push((item, image));
    }
    Ok(out)
}

// ---- commands ----

#[tauri::command]
pub async fn recent_list(
    session: State<'_, SessionState>,
    limit: Option<u32>,
) -> Result<Vec<RecentFile>, CmdError> {
    let Some(inner) = session.0.clone() else {
        return Ok(Vec::new());
    };
    // Stats up to 50 paths: keep it off the main thread.
    blocking(move || recent_files(&inner, limit)).await
}

fn recent_files(inner: &Inner, limit: Option<u32>) -> Result<Vec<RecentFile>, CmdError> {
    let rows = inner
        .db
        .recent_list(limit.unwrap_or(DEFAULT_RECENT_LIMIT) as usize)
        .map_err(db_err)?;
    Ok(rows
        .into_iter()
        // rows an older version left for the pictures of PDF pages
        .filter(|r| !crate::commands::is_pdf_page_picture(&r.path))
        .map(|r| {
            let path = Path::new(&r.path);
            RecentFile {
                file_name: path
                    .file_name()
                    .map_or_else(|| r.path.clone(), |n| n.to_string_lossy().into_owned()),
                exists: path.exists(),
                path: r.path,
                last_opened_ms: r.last_opened_ms,
                file_type: r.file_type,
                width: r.width,
                height: r.height,
            }
        })
        .collect())
}

/// Refreshes File ▸ Open Recent and tells every window.
fn notify_recents(app: &AppHandle, inner: &Inner) {
    crate::menu::set_recents(app, &menu_recents(inner));
    let _ = app.emit("recents-changed", ());
}

#[tauri::command]
pub fn recent_add(
    app: AppHandle,
    session: State<'_, SessionState>,
    path: String,
    file_type: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<(), CmdError> {
    let inner = session.require()?;
    // the picture of a PDF page is a temporary file: the PDF is the recent file
    if crate::commands::is_pdf_page_picture(&path) {
        return Ok(());
    }
    inner
        .db
        .recent_add(&RecentEntry {
            path: path.clone(),
            file_type,
            width,
            height,
        })
        .map_err(db_err)?;
    crate::bookmarks::remember(&inner.db, &path);
    notify_recents(&app, &inner);
    Ok(())
}

#[tauri::command]
pub fn recent_clear(app: AppHandle, session: State<'_, SessionState>) -> Result<(), CmdError> {
    let inner = session.require()?;
    inner.db.recent_clear().map_err(db_err)?;
    notify_recents(&app, &inner);
    Ok(())
}

#[tauri::command]
pub fn pref_get(session: State<'_, SessionState>, key: String) -> Result<Option<Value>, CmdError> {
    match &session.0 {
        Some(inner) => inner.db.pref_get(&key).map_err(db_err),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn pref_set(
    session: State<'_, SessionState>,
    key: String,
    value: Value,
) -> Result<(), CmdError> {
    session.require()?.db.pref_set(&key, &value).map_err(db_err)
}

/// Sets (`None`: clears) the folder Save writes new pictures to (Settings ▸ Save folder). In the Mac App Store sandbox
/// a bookmark of the folder is stored with it, so that it is still writable after a restart.
#[tauri::command]
pub fn set_save_folder(
    session: State<'_, SessionState>,
    path: Option<String>,
) -> Result<(), CmdError> {
    let path = path.filter(|p| !p.trim().is_empty());
    crate::bookmarks::set_save_folder(&session.require()?.db, path.as_deref()).map_err(db_err)
}

// ---- shared links (issue #287 §3.3: the shared chip) ----

/// The link the document `docKey` was shared as, if any (`None` too when the database is unavailable).
#[tauri::command]
pub fn shared_link_get(
    session: State<'_, SessionState>,
    doc_key: String,
) -> Result<Option<sc_db::SharedLink>, CmdError> {
    match &session.0 {
        Some(inner) => inner.db.shared_link_get(&doc_key).map_err(db_err),
        None => Ok(None),
    }
}

/// Pairs a document with the link it was just shared as (replacing an earlier pairing of that document).
#[tauri::command]
pub fn shared_link_set(
    session: State<'_, SessionState>,
    link: sc_db::SharedLink,
) -> Result<(), CmdError> {
    session.require()?.db.shared_link_set(&link).map_err(db_err)
}

/// Records the views just read for a publication (shown offline as the last known ones).
#[tauri::command]
pub fn shared_link_views(
    session: State<'_, SessionState>,
    publication_id: String,
    page_views: u64,
    raw_hits: u64,
) -> Result<(), CmdError> {
    session
        .require()?
        .db
        .shared_link_views(&publication_id, page_views, raw_hits, now_ms())
        .map_err(db_err)
}

/// Forgets every pairing with a publication (deleted, or gone from the service).
#[tauri::command]
pub fn shared_link_forget(
    session: State<'_, SessionState>,
    publication_id: String,
) -> Result<(), CmdError> {
    session
        .require()?
        .db
        .shared_link_forget(&publication_id)
        .map_err(db_err)
}

#[tauri::command]
pub fn recovery_begin(
    session: State<'_, SessionState>,
    window: WebviewWindow,
) -> Result<String, CmdError> {
    session.require()?;
    Ok(make_session_id(
        std::process::id(),
        window.label(),
        now_ms(),
    ))
}

#[tauri::command]
pub async fn recovery_save(
    state: Shared<'_>,
    session: State<'_, SessionState>,
    session_id: String,
    items: Vec<RecoveryItem>,
) -> Result<(), CmdError> {
    let inner = session.require()?;
    let state = state.inner().clone();
    blocking(move || {
        save_session(&inner, &session_id, items, &|doc| {
            let r = state.store.full_image(doc)?;
            Ok((r.width, r.height, r.pixels))
        })
    })
    .await
}

#[tauri::command]
pub async fn recovery_list(
    session: State<'_, SessionState>,
) -> Result<Vec<RecoverySession>, CmdError> {
    let Some(inner) = session.0.clone() else {
        return Ok(Vec::new());
    };
    blocking(move || {
        inner.purge_once();
        Ok(list_recoverable(&inner, RECOVERY_LISTED))
    })
    .await
}

/// The `keep` newest orphaned sessions; the older ones are deleted.
fn list_recoverable(inner: &Inner, keep: usize) -> Vec<RecoverySession> {
    let orphans = inner.store.list_orphaned();
    if orphans.len() > keep {
        let mut owned = inner.lock_owned();
        for m in &orphans[keep..] {
            let _ = inner.delete_session(&mut owned, &m.session_id);
        }
    }
    orphans.iter().take(keep).map(session_info).collect()
}

#[tauri::command]
pub async fn recovery_restore(
    state: Shared<'_>,
    session: State<'_, SessionState>,
    session_id: String,
) -> Result<Vec<RecoveredItem>, CmdError> {
    let inner = session.require()?;
    let state = state.inner().clone();
    let max_pixels = state.max_pixels;
    blocking(move || {
        load_session(&inner, &session_id, max_pixels)?
            .into_iter()
            .map(|(item, image)| {
                let (missing, changed) = source_state(&item);
                let image = image
                    .map(|img| {
                        state.store.insert_derived(
                            Raster {
                                width: img.width,
                                height: img.height,
                                pixels: img.pixels,
                            },
                            &item.file_name,
                        )
                    })
                    .transpose()?;
                Ok(RecoveredItem {
                    key: item.key,
                    source_path: item.source_path,
                    file_name: item.file_name,
                    annotations: item.annotations,
                    crop: item.crop,
                    backdrop: item.backdrop,
                    image,
                    source_changed: missing || changed,
                })
            })
            .collect()
    })
    .await
}

#[tauri::command]
pub async fn recovery_discard(
    session: State<'_, SessionState>,
    session_id: String,
) -> Result<(), CmdError> {
    let Some(inner) = session.0.clone() else {
        return Ok(());
    };
    // May wait for a save that is encoding a PNG: never on the main thread.
    blocking(move || {
        let mut owned = inner.lock_owned();
        inner.delete_session(&mut owned, &session_id)
    })
    .await
}

/// Lets go of a session without deleting it (an image closed without saving): from now on it is listed and
/// restored like an orphaned one. `None` when it has no snapshot. A later `recovery_save` takes it back.
#[tauri::command]
pub async fn recovery_release(
    session: State<'_, SessionState>,
    session_id: String,
) -> Result<Option<RecoverySession>, CmdError> {
    let Some(inner) = session.0.clone() else {
        return Ok(None);
    };
    blocking(move || release_session(&inner, &session_id)).await
}

fn release_session(inner: &Inner, session_id: &str) -> Result<Option<RecoverySession>, CmdError> {
    inner.lock_owned().remove(session_id);
    match inner.store.load_manifest(session_id) {
        Ok(m) => Ok(Some(session_info(&m))),
        Err(sc_db::DbError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(db_err(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn inner(dir: &Path) -> Inner {
        Inner {
            db: Db::open_in_memory().unwrap(),
            store: RecoveryStore::new(dir.join("recovery")),
            owned: Mutex::new(HashMap::new()),
            purged: Once::new(),
        }
    }

    fn item(key: &str, doc: Option<u64>, src: Option<&Path>) -> RecoveryItem {
        RecoveryItem {
            key: key.into(),
            source_path: src.map(|p| p.to_string_lossy().into_owned()),
            file_name: format!("{key}.png"),
            annotations: json!([{"a": 1}, {"a": 2}]),
            crop: json!({"x": 0, "y": 0, "w": 1, "h": 1}),
            backdrop: json!({"padding": 8}),
            image_doc_id: doc,
            source_modified_ms: None,
            source_size: None,
        }
    }

    fn px(doc: u64) -> Result<Pixels, CmdError> {
        Ok((2, 2, vec![doc as u8; 16]))
    }

    fn sid() -> String {
        make_session_id(std::process::id(), "main", 42)
    }

    #[test]
    fn session_id_round_trip() {
        let id = make_session_id(12, "main", 1700);
        assert_eq!(id, "12-main-1700");
        assert_eq!(parse_session_id(&id), Some((12, "main".into(), 1700)));
        let odd = make_session_id(7, "a/b:c-d", 9);
        assert_eq!(odd, "7-a_b_c-d-9");
        assert_eq!(parse_session_id(&odd), Some((7, "a_b_c-d".into(), 9)));
        assert_eq!(parse_session_id("nonsense"), None);
        assert_eq!(parse_session_id("x-main-5"), None);
    }

    #[test]
    fn source_state_compares_size_and_mtime() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.png");
        std::fs::write(&f, b"12345").unwrap();
        let meta = std::fs::metadata(&f).unwrap();
        let mut it = ManifestItem {
            key: "k".into(),
            source_path: Some(f.to_string_lossy().into_owned()),
            file_name: "a.png".into(),
            annotations: json!([]),
            crop: Value::Null,
            backdrop: Value::Null,
            image_doc_id: None,
            source_modified_ms: mtime_ms(&meta),
            source_size: Some(5),
            image_file: None,
        };
        assert_eq!(source_state(&it), (false, false));
        it.source_size = Some(6);
        assert_eq!(source_state(&it), (false, true));
        it.source_size = Some(5);
        it.source_modified_ms = Some(1);
        assert_eq!(source_state(&it), (false, true));
        it.source_size = None;
        it.source_modified_ms = None;
        assert_eq!(source_state(&it), (false, false));
        std::fs::remove_file(&f).unwrap();
        assert_eq!(source_state(&it), (true, false));
        it.source_path = None;
        assert_eq!(source_state(&it), (false, false));
    }

    #[test]
    fn save_stores_images_once_and_prunes() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        let calls = std::cell::RefCell::new(Vec::new());
        let fetch = |d: u64| {
            calls.borrow_mut().push(d);
            px(d)
        };
        save_session(
            &s,
            &id,
            vec![
                item("a", Some(1), None),
                item("b", None, Some(Path::new("/x/b.png"))),
            ],
            &fetch,
        )
        .unwrap();
        save_session(
            &s,
            &id,
            vec![item("a", Some(1), None), item("c", Some(2), None)],
            &fetch,
        )
        .unwrap();
        // Doc 1 is fetched once; doc 2 once.
        assert_eq!(*calls.borrow(), [1, 2]);
        let m = s.store.load_manifest(&id).unwrap();
        assert_eq!(m.window, "main");
        assert_eq!(m.items.len(), 2);
        assert_eq!(m.items[0].image_file.as_deref(), Some("img-1.png"));
        let rows = s.db.recovery_list().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, id);
        assert_eq!(rows[0].source_path, None);
        // Dropping doc 1 removes its PNG.
        save_session(&s, &id, vec![item("c", Some(2), None)], &fetch).unwrap();
        assert!(!s.store.has_image(&id, 1));
        assert!(s.store.has_image(&id, 2));
        // created_ms is stable across saves.
        assert_eq!(s.store.load_manifest(&id).unwrap().created_ms, m.created_ms);
    }

    #[test]
    fn save_row_uses_first_source_path() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        save_session(
            &s,
            &sid(),
            vec![item("a", None, Some(Path::new("/x/a.png")))],
            &|d| px(d),
        )
        .unwrap();
        assert_eq!(
            s.db.recovery_list().unwrap()[0].source_path.as_deref(),
            Some("/x/a.png")
        );
    }

    #[test]
    fn empty_items_discard_the_session() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        save_session(&s, &id, vec![item("a", Some(1), None)], &|d| px(d)).unwrap();
        save_session(&s, &id, vec![], &|d| px(d)).unwrap();
        assert!(!s.store.session_dir(&id).unwrap().exists());
        assert!(s.db.recovery_list().unwrap().is_empty());
    }

    #[test]
    fn unfetchable_image_skips_only_that_item() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        let fetch = |d: u64| {
            if d == 9 {
                Err(CmdError::new("not_found", "closed"))
            } else {
                px(d)
            }
        };
        save_session(
            &s,
            &id,
            vec![item("a", Some(9), None), item("b", Some(1), None)],
            &fetch,
        )
        .unwrap();
        let m = s.store.load_manifest(&id).unwrap();
        assert_eq!(m.items.len(), 1);
        assert_eq!(m.items[0].key, "b");
        // Only unfetchable items: nothing to keep.
        save_session(&s, &id, vec![item("a", Some(9), None)], &fetch).unwrap();
        assert!(!s.store.session_dir(&id).unwrap().exists());
    }

    #[test]
    fn rejects_foreign_or_malformed_session_ids() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let other = make_session_id(std::process::id().wrapping_add(1), "main", 1);
        for bad in [other.as_str(), "garbage", "../x"] {
            let err = save_session(&s, bad, vec![item("a", None, None)], &|d| px(d)).unwrap_err();
            assert_eq!(err.code, "invalid", "{bad}");
        }
    }

    #[test]
    fn load_restores_items_and_images() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        save_session(
            &s,
            &id,
            vec![
                item("a", Some(3), None),
                item("b", None, Some(Path::new("/gone.png"))),
            ],
            &|d| px(d),
        )
        .unwrap();
        let loaded = load_session(&s, &id, u64::MAX).unwrap();
        assert_eq!(loaded.len(), 2);
        let img = loaded[0].1.as_ref().unwrap();
        assert_eq!((img.width, img.height), (2, 2));
        assert_eq!(img.pixels, vec![3u8; 16]);
        assert!(loaded[1].1.is_none());
        assert_eq!(loaded[0].0.annotations, json!([{"a": 1}, {"a": 2}]));
        assert_eq!(
            load_session(&s, "1-main-1", u64::MAX).unwrap_err().code,
            "not_found"
        );
    }

    #[test]
    fn restore_skips_items_over_the_pixel_limit() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        save_session(
            &s,
            &id,
            vec![item("a", Some(1), None), item("b", Some(2), None)],
            &|d| {
                if d == 1 {
                    Ok((10, 10, vec![0; 400]))
                } else {
                    px(d)
                }
            },
        )
        .unwrap();
        let loaded = load_session(&s, &id, 50).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].0.key, "b");
    }

    #[test]
    fn save_holds_the_owner_lock_until_discard() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        save_session(&s, &id, vec![item("a", None, None)], &|d| px(d)).unwrap();
        // A second handle (another process in real life) cannot take the lock while the session lives.
        assert!(s.store.acquire_owner_lock(&id).is_err());
        let mut owned = s.lock_owned();
        s.delete_session(&mut owned, &id).unwrap();
        assert!(owned.is_empty());
        assert!(!s.store.session_dir(&id).unwrap().exists());
    }

    #[test]
    fn a_released_session_is_listed_and_can_be_taken_back() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        assert!(release_session(&s, &id).unwrap().is_none());
        save_session(&s, &id, vec![item("a", Some(1), None)], &|d| px(d)).unwrap();
        assert!(list_recoverable(&s, 10).is_empty());
        let info = release_session(&s, &id).unwrap().unwrap();
        assert_eq!((info.id.as_str(), info.items.len()), (id.as_str(), 1));
        // Not owned any more: quitting with "discard" does not delete it, and it is offered again.
        assert!(s.lock_owned().is_empty());
        assert_eq!(list_recoverable(&s, 10)[0].id, id);
        assert_eq!(load_session(&s, &id, u64::MAX).unwrap().len(), 1);
        // Saving to it again takes it back.
        save_session(&s, &id, vec![item("b", Some(1), None)], &|d| px(d)).unwrap();
        assert!(s.lock_owned().contains_key(&id));
        assert!(list_recoverable(&s, 10).is_empty());
    }

    #[test]
    fn info_counts_annotations_and_flags() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let id = sid();
        save_session(
            &s,
            &id,
            vec![
                item("a", Some(1), None),
                item("b", None, Some(Path::new("/gone.png"))),
            ],
            &|d| px(d),
        )
        .unwrap();
        let info = session_info(&s.store.load_manifest(&id).unwrap());
        assert_eq!(info.id, id);
        assert_eq!(info.items[0].annotation_count, 2);
        assert!(info.items[0].edited);
        assert!(!info.items[1].edited);
        assert!(info.items[1].source_missing);
        assert!(!info.items[1].source_changed);
        // Sessions this process holds are never listed as orphaned.
        assert!(s.store.list_orphaned().is_empty());
    }

    #[test]
    fn lists_the_newest_orphans_and_deletes_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        // A pid that is certainly not running: these sessions are orphaned.
        let dead = 0x7fff_fff0;
        for n in 1..=4u64 {
            s.store
                .save_manifest(&Manifest {
                    version: sc_db::MANIFEST_VERSION,
                    session_id: make_session_id(dead, "main", n),
                    pid: dead,
                    window: "main".into(),
                    created_ms: n,
                    updated_ms: n,
                    items: vec![],
                })
                .unwrap();
        }
        let ids: Vec<_> = list_recoverable(&s, 2).into_iter().map(|x| x.id).collect();
        assert_eq!(
            ids,
            [
                make_session_id(dead, "main", 4),
                make_session_id(dead, "main", 3)
            ]
        );
        let left: Vec<_> = s
            .store
            .list_sessions()
            .into_iter()
            .map(|m| m.session_id)
            .collect();
        assert_eq!(left, ids);
    }

    #[test]
    fn old_snapshots_and_stale_rows_are_purged_once() {
        let dir = tempfile::tempdir().unwrap();
        let s = inner(dir.path());
        let dead = 0x7fff_fff0;
        let now = now_ms();
        let snapshot = |id: &str, updated_ms: u64| {
            s.store
                .save_manifest(&Manifest {
                    version: sc_db::MANIFEST_VERSION,
                    session_id: id.into(),
                    pid: dead,
                    window: "main".into(),
                    created_ms: updated_ms,
                    updated_ms,
                    items: vec![],
                })
                .unwrap();
        };
        let row = |id: &str| {
            s.db.recovery_upsert(&RecoveryRow {
                id: id.into(),
                source_path: None,
                recovery_path: s.store.session_dir(id).unwrap().display().to_string(),
                created_ms: now,
                updated_ms: now,
            })
            .unwrap();
        };
        let old = make_session_id(dead, "main", 1);
        let recent = make_session_id(dead, "main", 2);
        let gone = make_session_id(dead, "main", 3);
        snapshot(&old, now - RECOVERY_MAX_AGE_MS - 60_000);
        snapshot(&recent, now - RECOVERY_MAX_AGE_MS + 60_000);
        for id in [&old, &recent, &gone] {
            row(id);
        }
        // a session this run began before the list was asked for
        let own = sid();
        save_session(&s, &own, vec![item("a", Some(1), None)], &|d| px(d)).unwrap();

        s.purge_once();
        assert!(!s.store.session_dir(&old).unwrap().exists());
        let listed: Vec<_> = list_recoverable(&s, 10).into_iter().map(|x| x.id).collect();
        assert_eq!(listed, std::slice::from_ref(&recent));
        assert_eq!(load_session(&s, &own, u64::MAX).unwrap().len(), 1);
        let mut rows: Vec<_> =
            s.db.recovery_list()
                .unwrap()
                .into_iter()
                .map(|r| r.id)
                .collect();
        rows.sort();
        let mut kept = vec![recent, own];
        kept.sort();
        assert_eq!(rows, kept);

        // the second list of the run (another window) deletes nothing more
        snapshot(&old, now - RECOVERY_MAX_AGE_MS - 60_000);
        s.purge_once();
        assert!(s.store.session_dir(&old).unwrap().exists());
    }
}
