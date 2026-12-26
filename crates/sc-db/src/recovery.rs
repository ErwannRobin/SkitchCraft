//! Recovery snapshots on disk: `<root>/<session id>/manifest.json` plus `img-<docId>.png` (PRD §9.6).

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{DbError, process_alive};

/// Version written to and required from `manifest.json`.
pub const MANIFEST_VERSION: u32 = 1;

const MANIFEST_FILE: &str = "manifest.json";
const OWNER_LOCK_FILE: &str = "owner.lock";
const MAX_IMAGE_SIDE: u32 = 65_536;
const MAX_DECODE_ALLOC: u64 = 2 << 30;

/// Unix milliseconds now.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// File name of the stored image of a document.
pub fn image_file_name(doc_id: u64) -> String {
    format!("img-{doc_id}.png")
}

/// One unsaved item of a snapshot (`RecoveryItem` plus its stored image).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestItem {
    /// Navigation key of the item.
    pub key: String,
    /// Source file, when the item has one.
    #[serde(default)]
    pub source_path: Option<String>,
    /// Display name.
    pub file_name: String,
    /// Annotations, stored verbatim.
    #[serde(default)]
    pub annotations: Value,
    /// Crop, stored verbatim.
    #[serde(default)]
    pub crop: Value,
    /// Backdrop of the document, stored verbatim (null: none; absent in snapshots written before it existed).
    #[serde(default)]
    pub backdrop: Value,
    /// Document the image came from (informational; ids do not survive a restart).
    #[serde(default)]
    pub image_doc_id: Option<u64>,
    /// Source mtime at snapshot time, Unix milliseconds.
    #[serde(default)]
    pub source_modified_ms: Option<u64>,
    /// Source size at snapshot time.
    #[serde(default)]
    pub source_size: Option<u64>,
    /// `img-<docId>.png` when pixels were preserved.
    #[serde(default)]
    pub image_file: Option<String>,
}

/// `manifest.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    /// Always [`MANIFEST_VERSION`].
    pub version: u32,
    /// Session id, equal to the directory name.
    pub session_id: String,
    /// Process that owns the session.
    pub pid: u32,
    /// Window label.
    pub window: String,
    /// Unix milliseconds.
    pub created_ms: u64,
    /// Unix milliseconds.
    pub updated_ms: u64,
    /// Unsaved items.
    pub items: Vec<ManifestItem>,
}

/// A decoded stored image.
#[derive(Debug, Clone)]
pub struct StoredImage {
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
    /// `width * height * 4` RGBA bytes.
    pub pixels: Vec<u8>,
}

/// The `recovery` directory.
#[derive(Debug, Clone)]
pub struct RecoveryStore {
    root: PathBuf,
}

impl RecoveryStore {
    /// A store rooted at `root` (created on first write).
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    /// The root directory.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Directory of a session. Ids are single path components, so a caller cannot escape the root.
    pub fn session_dir(&self, id: &str) -> Result<PathBuf, DbError> {
        let ok = !id.is_empty()
            && id != "."
            && id != ".."
            && id.len() <= 200
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
        if !ok {
            return Err(DbError::Invalid(format!("invalid session id {id:?}")));
        }
        Ok(self.root.join(id))
    }

    fn ensure_session_dir(&self, id: &str) -> Result<PathBuf, DbError> {
        let dir = self.session_dir(id)?;
        create_private_dir(&self.root)?;
        create_private_dir(&dir)?;
        Ok(dir)
    }

    /// Whether the image of `doc_id` is already stored in the session.
    pub fn has_image(&self, id: &str, doc_id: u64) -> bool {
        self.session_dir(id)
            .is_ok_and(|d| d.join(image_file_name(doc_id)).is_file())
    }

    /// Stores the image of `doc_id` once as a lossless PNG. Returns the file name; an existing file is reused.
    pub fn write_image(
        &self,
        id: &str,
        doc_id: u64,
        width: u32,
        height: u32,
        rgba: &[u8],
    ) -> Result<String, DbError> {
        let dir = self.ensure_session_dir(id)?;
        let name = image_file_name(doc_id);
        let target = dir.join(&name);
        if target.is_file() {
            return Ok(name);
        }
        if width == 0
            || height == 0
            || rgba.len() as u64 != u64::from(width) * u64::from(height) * 4
        {
            return Err(DbError::Invalid("image has inconsistent dimensions".into()));
        }
        let tmp = dir.join(format!("{name}.tmp"));
        let written = encode_png(&tmp, width, height, rgba);
        if let Err(e) = written.and_then(|()| std::fs::rename(&tmp, &target).map_err(Into::into)) {
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
        Ok(name)
    }

    fn image_reader(
        &self,
        id: &str,
        file: &str,
    ) -> Result<image::ImageReader<std::io::BufReader<std::fs::File>>, DbError> {
        if !is_image_file_name(file) {
            return Err(DbError::Invalid(format!("invalid image file {file:?}")));
        }
        let path = self.session_dir(id)?.join(file);
        let mut reader = image::ImageReader::open(&path)?.with_guessed_format()?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(MAX_IMAGE_SIDE);
        limits.max_image_height = Some(MAX_IMAGE_SIDE);
        limits.max_alloc = Some(MAX_DECODE_ALLOC);
        reader.limits(limits);
        Ok(reader)
    }

    /// Pixel size of a stored image, read from its header only.
    pub fn image_size(&self, id: &str, file: &str) -> Result<(u32, u32), DbError> {
        self.image_reader(id, file)?
            .into_dimensions()
            .map_err(|e| DbError::Invalid(format!("{file}: {e}")))
    }

    /// Decodes a stored image (sides up to 65 536, at most 2 GiB of memory).
    /// `file` must be an `img-<docId>.png` name.
    pub fn read_image(&self, id: &str, file: &str) -> Result<StoredImage, DbError> {
        let img = self
            .image_reader(id, file)?
            .decode()
            .map_err(|e| DbError::Invalid(format!("{file}: {e}")))?
            .into_rgba8();
        Ok(StoredImage {
            width: img.width(),
            height: img.height(),
            pixels: img.into_raw(),
        })
    }

    /// Writes `manifest.json` atomically, then deletes images it no longer references.
    pub fn save_manifest(&self, manifest: &Manifest) -> Result<(), DbError> {
        if manifest.version != MANIFEST_VERSION {
            return Err(DbError::Invalid(format!(
                "unsupported manifest version {}",
                manifest.version
            )));
        }
        let dir = self.ensure_session_dir(&manifest.session_id)?;
        let mut referenced = HashSet::new();
        for item in &manifest.items {
            if let Some(f) = &item.image_file {
                if !is_image_file_name(f) {
                    return Err(DbError::Invalid(format!("invalid image file {f:?}")));
                }
                referenced.insert(f.clone());
            }
        }
        let json = serde_json::to_vec_pretty(manifest)
            .map_err(|e| DbError::Invalid(format!("manifest: {e}")))?;
        let tmp = dir.join(format!("{MANIFEST_FILE}.tmp"));
        let target = dir.join(MANIFEST_FILE);
        if let Err(e) = std::fs::write(&tmp, json).and_then(|()| std::fs::rename(&tmp, &target)) {
            let _ = std::fs::remove_file(&tmp);
            return Err(e.into());
        }
        // Best effort: a leftover file only costs disk space.
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if is_image_file_name(&name) && !referenced.contains(&name) {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        Ok(())
    }

    /// Reads a session's manifest.
    pub fn load_manifest(&self, id: &str) -> Result<Manifest, DbError> {
        let bytes = std::fs::read(self.session_dir(id)?.join(MANIFEST_FILE))?;
        let manifest: Manifest = serde_json::from_slice(&bytes)
            .map_err(|e| DbError::Invalid(format!("manifest of {id}: {e}")))?;
        if manifest.version != MANIFEST_VERSION {
            return Err(DbError::Invalid(format!(
                "unsupported manifest version {}",
                manifest.version
            )));
        }
        if manifest.session_id != id {
            return Err(DbError::Invalid(format!(
                "manifest of {id} names session {}",
                manifest.session_id
            )));
        }
        Ok(manifest)
    }

    /// Deletes a session directory (no error when absent).
    pub fn delete_session(&self, id: &str) -> Result<(), DbError> {
        match std::fs::remove_dir_all(self.session_dir(id)?) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.into()),
        }
    }

    fn session_ids(&self) -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(&self.root) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .filter_map(|e| e.file_name().into_string().ok())
            .collect()
    }

    /// Every session with a readable manifest, newest update first.
    pub fn list_sessions(&self) -> Vec<Manifest> {
        let mut out: Vec<Manifest> = self
            .session_ids()
            .iter()
            .filter_map(|id| self.load_manifest(id).ok())
            .collect();
        out.sort_by(|a, b| {
            b.updated_ms
                .cmp(&a.updated_ms)
                .then_with(|| a.session_id.cmp(&b.session_id))
        });
        out
    }

    /// Takes the exclusive owner lock of a session (`owner.lock`) and returns the handle. The owning process
    /// keeps it for the lifetime of the session: the OS releases it when the process dies, which is how
    /// other instances recognise an orphan (immune to pid reuse). Drop the handle before deleting the
    /// session (Windows cannot delete an open file).
    pub fn acquire_owner_lock(&self, id: &str) -> Result<std::fs::File, DbError> {
        let dir = self.ensure_session_dir(id)?;
        let file = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(dir.join(OWNER_LOCK_FILE))?;
        file.try_lock().map_err(|e| match e {
            std::fs::TryLockError::WouldBlock => {
                DbError::Invalid(format!("session {id} is owned by another process"))
            }
            std::fs::TryLockError::Error(e) => DbError::Io(e),
        })?;
        Ok(file)
    }

    /// Whether nobody owns the session. A held `owner.lock` means alive; a free one means the owner is gone.
    /// Sessions without a lock file (older snapshots) fall back to the pid check.
    fn is_orphaned(&self, m: &Manifest) -> bool {
        let Ok(dir) = self.session_dir(&m.session_id) else {
            return false;
        };
        match std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(dir.join(OWNER_LOCK_FILE))
        {
            Ok(file) => match file.try_lock() {
                Ok(()) => {
                    let _ = file.unlock();
                    true
                }
                // Held by a live owner, or not decidable: never offer a possibly live session.
                Err(_) => false,
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => !process_alive(m.pid),
            Err(_) => false,
        }
    }

    /// Sessions whose owner is gone. Sessions of this process are never returned.
    pub fn list_orphaned(&self) -> Vec<Manifest> {
        let own = std::process::id();
        self.list_sessions()
            .into_iter()
            .filter(|m| m.pid != own && self.is_orphaned(m))
            .collect()
    }

    /// Ids of this process's sessions.
    pub fn own_session_ids(&self) -> Vec<String> {
        let own = std::process::id();
        self.list_sessions()
            .into_iter()
            .filter(|m| m.pid == own)
            .map(|m| m.session_id)
            .collect()
    }

    /// Deletes sessions not updated for `max_age_ms` (directories without a readable manifest use their own
    /// modification time). Returns the removed ids.
    pub fn purge_older_than(&self, max_age_ms: u64, now_ms: u64) -> Vec<String> {
        let mut removed = Vec::new();
        for id in self.session_ids() {
            let updated = match self.load_manifest(&id) {
                Ok(m) => m.updated_ms,
                Err(_) => self
                    .session_dir(&id)
                    .ok()
                    .and_then(|d| std::fs::metadata(d).ok())
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(now_ms, |d| d.as_millis() as u64),
            };
            if now_ms.saturating_sub(updated) > max_age_ms && self.delete_session(&id).is_ok() {
                removed.push(id);
            }
        }
        removed
    }
}

fn is_image_file_name(name: &str) -> bool {
    name.strip_prefix("img-")
        .and_then(|s| s.strip_suffix(".png"))
        .is_some_and(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()))
}

fn encode_png(path: &Path, width: u32, height: u32, rgba: &[u8]) -> Result<(), DbError> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use image::{ExtendedColorType, ImageEncoder};
    let file = std::io::BufWriter::new(
        std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(path)?,
    );
    PngEncoder::new_with_quality(file, CompressionType::Fast, FilterType::Sub)
        .write_image(rgba, width, height, ExtendedColorType::Rgba8)
        .map_err(|e| DbError::Invalid(format!("png encode: {e}")))
}

fn create_private_dir(dir: &Path) -> std::io::Result<()> {
    let mut b = std::fs::DirBuilder::new();
    b.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
    b.create(dir)?;
    #[cfg(unix)]
    if std::fs::symlink_metadata(dir)?.is_dir() {
        std::fs::set_permissions(dir, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn item(key: &str, doc: Option<u64>, image: Option<String>) -> ManifestItem {
        ManifestItem {
            key: key.into(),
            source_path: Some(format!("/x/{key}.png")),
            file_name: format!("{key}.png"),
            annotations: json!([{"kind": "arrow"}]),
            crop: json!({"x": 1, "y": 2, "w": 3, "h": 4}),
            backdrop: json!({"padding": 8}),
            image_doc_id: doc,
            source_modified_ms: Some(123),
            source_size: Some(456),
            image_file: image,
        }
    }

    fn manifest(id: &str, pid: u32, updated: u64, items: Vec<ManifestItem>) -> Manifest {
        Manifest {
            version: MANIFEST_VERSION,
            session_id: id.into(),
            pid,
            window: "main".into(),
            created_ms: 1,
            updated_ms: updated,
            items,
        }
    }

    fn rgba(w: u32, h: u32, seed: u8) -> Vec<u8> {
        (0..w * h * 4)
            .map(|i| (i as u8).wrapping_mul(7).wrapping_add(seed))
            .collect()
    }

    /// A pid that is certainly not running (above every OS pid limit in practice).
    fn dead_pid() -> u32 {
        0x7fff_fff0
    }

    #[test]
    fn session_id_validation() {
        let s = RecoveryStore::new("/tmp/none");
        for bad in ["", ".", "..", "a/b", "a\\b", "../x", "a b", "é"] {
            assert!(s.session_dir(bad).is_err(), "{bad:?}");
        }
        assert!(s.session_dir("123-main-1700000000000").is_ok());
        assert!(s.session_dir("1-w2-5").is_ok());
    }

    #[test]
    fn manifest_round_trip_and_shape() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path().join("recovery"));
        let m = manifest(
            "1-main-5",
            1,
            9,
            vec![
                item("a", Some(3), Some("img-3.png".into())),
                item("b", None, None),
            ],
        );
        store
            .write_image("1-main-5", 3, 2, 2, &rgba(2, 2, 0))
            .unwrap();
        store.save_manifest(&m).unwrap();
        assert_eq!(store.load_manifest("1-main-5").unwrap(), m);
        let raw: Value = serde_json::from_slice(
            &std::fs::read(store.session_dir("1-main-5").unwrap().join("manifest.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(raw["version"], 1);
        assert_eq!(raw["sessionId"], "1-main-5");
        assert_eq!(raw["items"][0]["imageFile"], "img-3.png");
        assert!(raw["items"][1]["imageFile"].is_null());
        assert_eq!(raw["items"][0]["sourceModifiedMs"], 123);
        // No temp file is left behind.
        let leftovers: Vec<_> = std::fs::read_dir(store.session_dir("1-main-5").unwrap())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn image_written_once_and_reused() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        let px = rgba(5, 4, 9);
        assert!(!store.has_image("s", 7));
        let name = store.write_image("s", 7, 5, 4, &px).unwrap();
        assert_eq!(name, "img-7.png");
        assert!(store.has_image("s", 7));
        let path = store.session_dir("s").unwrap().join(&name);
        let before = std::fs::metadata(&path).unwrap().modified().unwrap();
        // Different pixels for the same id are ignored: the first write wins.
        std::thread::sleep(std::time::Duration::from_millis(20));
        store.write_image("s", 7, 5, 4, &rgba(5, 4, 200)).unwrap();
        assert_eq!(
            std::fs::metadata(&path).unwrap().modified().unwrap(),
            before
        );
        let img = store.read_image("s", &name).unwrap();
        assert_eq!((img.width, img.height), (5, 4));
        assert_eq!(img.pixels, px);
    }

    #[test]
    fn png_keeps_alpha_losslessly() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        let px = vec![10, 20, 30, 0, 255, 0, 0, 128, 1, 2, 3, 255, 9, 8, 7, 1];
        store.write_image("s", 1, 2, 2, &px).unwrap();
        assert_eq!(store.read_image("s", "img-1.png").unwrap().pixels, px);
    }

    #[test]
    fn rejects_bad_pixel_buffers_and_names() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        assert!(store.write_image("s", 1, 2, 2, &[0; 3]).is_err());
        assert!(store.write_image("s", 1, 0, 2, &[]).is_err());
        assert!(!store.has_image("s", 1));
        assert!(store.read_image("s", "../x.png").is_err());
        assert!(store.read_image("s", "manifest.json").is_err());
        let mut m = manifest("s", 1, 1, vec![item("a", None, Some("../evil.png".into()))]);
        assert!(store.save_manifest(&m).is_err());
        m.items.clear();
        m.version = 2;
        assert!(store.save_manifest(&m).is_err());
    }

    #[test]
    fn unreferenced_images_are_removed() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        for d in [1, 2, 3] {
            store.write_image("s", d, 1, 1, &[1, 2, 3, 4]).unwrap();
        }
        store
            .save_manifest(&manifest(
                "s",
                1,
                1,
                vec![item("a", Some(2), Some("img-2.png".into()))],
            ))
            .unwrap();
        assert!(!store.has_image("s", 1));
        assert!(store.has_image("s", 2));
        assert!(!store.has_image("s", 3));
    }

    #[test]
    fn load_rejects_corrupt_and_mismatched_manifests() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        assert!(store.load_manifest("nope").is_err());
        let d = store.session_dir("bad").unwrap();
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("manifest.json"), b"{not json").unwrap();
        assert!(store.load_manifest("bad").is_err());
        store.save_manifest(&manifest("one", 1, 1, vec![])).unwrap();
        std::fs::rename(
            store.session_dir("one").unwrap(),
            store.session_dir("two").unwrap(),
        )
        .unwrap();
        assert!(store.load_manifest("two").is_err());
    }

    #[test]
    fn delete_session_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        store.save_manifest(&manifest("s", 1, 1, vec![])).unwrap();
        store.delete_session("s").unwrap();
        assert!(!store.session_dir("s").unwrap().exists());
        store.delete_session("s").unwrap();
        assert!(store.delete_session("../s").is_err());
    }

    #[test]
    fn lists_only_orphaned_sessions() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path().join("recovery"));
        let own = std::process::id();
        store
            .save_manifest(&manifest("own", own, 5, vec![]))
            .unwrap();
        store
            .save_manifest(&manifest("dead-old", dead_pid(), 10, vec![]))
            .unwrap();
        store
            .save_manifest(&manifest("dead-new", dead_pid(), 20, vec![]))
            .unwrap();
        // A live foreign process: the parent of this test (init for pid 1) is alive on unix.
        #[cfg(unix)]
        store
            .save_manifest(&manifest("live", 1, 30, vec![]))
            .unwrap();
        // Junk is ignored.
        std::fs::create_dir_all(store.root().join("junk")).unwrap();
        std::fs::write(store.root().join("file.txt"), b"x").unwrap();

        let ids: Vec<_> = store
            .list_orphaned()
            .into_iter()
            .map(|m| m.session_id)
            .collect();
        assert_eq!(ids, ["dead-new", "dead-old"]);
        assert_eq!(store.own_session_ids(), ["own"]);
        assert!(store.list_sessions().len() >= 3);
    }

    #[test]
    fn owner_lock_decides_orphans_not_the_pid() {
        let _no_spawn = crate::SPAWN_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        // A foreign pid that is alive (pid reuse after a crash): only the lock tells the truth.
        #[cfg(unix)]
        let pid = 1;
        #[cfg(not(unix))]
        let pid = dead_pid();
        store
            .save_manifest(&manifest("crashed", pid, 5, vec![]))
            .unwrap();
        store
            .save_manifest(&manifest("running", pid, 6, vec![]))
            .unwrap();
        let held = store.acquire_owner_lock("running").unwrap();
        // "crashed" had a lock once; its owner died, so the file is free.
        drop(store.acquire_owner_lock("crashed").unwrap());
        let ids: Vec<_> = store
            .list_orphaned()
            .into_iter()
            .map(|m| m.session_id)
            .collect();
        assert_eq!(ids, ["crashed"]);
        // The lock is exclusive: a second handle cannot take it, and the listing did not disturb it.
        assert!(store.acquire_owner_lock("running").is_err());
        drop(held);
        let ids: Vec<_> = store
            .list_orphaned()
            .into_iter()
            .map(|m| m.session_id)
            .collect();
        assert_eq!(ids, ["running", "crashed"]);
    }

    #[test]
    fn two_handles_conflict_on_the_owner_lock() {
        let _no_spawn = crate::SPAWN_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        let a = store.acquire_owner_lock("s").unwrap();
        let b = std::fs::OpenOptions::new()
            .write(true)
            .open(store.session_dir("s").unwrap().join("owner.lock"))
            .unwrap();
        assert!(matches!(
            b.try_lock(),
            Err(std::fs::TryLockError::WouldBlock)
        ));
        drop(a);
        assert!(b.try_lock().is_ok());
    }

    #[test]
    fn sessions_without_lock_file_use_the_pid_check() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        store
            .save_manifest(&manifest("old", dead_pid(), 5, vec![]))
            .unwrap();
        assert_eq!(store.list_orphaned().len(), 1);
    }

    #[test]
    fn oversized_images_are_rejected_by_limits() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        // 1 x 70000 passes the encoder but exceeds the side limit.
        store
            .write_image("s", 1, 1, 70_000, &vec![0u8; 70_000 * 4])
            .unwrap();
        assert!(store.image_size("s", "img-1.png").is_err());
        assert!(store.read_image("s", "img-1.png").is_err());
        store.write_image("s", 2, 3, 2, &[0u8; 24]).unwrap();
        assert_eq!(store.image_size("s", "img-2.png").unwrap(), (3, 2));
    }

    #[test]
    fn purges_old_sessions_only() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        let day = 24 * 3600 * 1000;
        let now = 100 * day;
        store
            .save_manifest(&manifest("old", 1, now - 31 * day, vec![]))
            .unwrap();
        store
            .save_manifest(&manifest("fresh", 1, now - 29 * day, vec![]))
            .unwrap();
        let removed = store.purge_older_than(30 * day, now);
        assert_eq!(removed, ["old"]);
        assert!(!store.session_dir("old").unwrap().exists());
        assert!(store.session_dir("fresh").unwrap().exists());
    }

    #[test]
    fn purge_handles_unreadable_manifest_by_dir_age() {
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path());
        let d = store.session_dir("broken").unwrap();
        std::fs::create_dir_all(&d).unwrap();
        // Fresh directory: kept now, removed when "now" is far in the future.
        assert!(store.purge_older_than(1000, now_ms()).is_empty());
        let removed = store.purge_older_than(1000, now_ms() + 10_000_000);
        assert_eq!(removed, ["broken"]);
    }

    #[cfg(unix)]
    #[test]
    fn directories_are_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(dir.path().join("recovery"));
        store.save_manifest(&manifest("s", 1, 1, vec![])).unwrap();
        for p in [store.root().to_path_buf(), store.session_dir("s").unwrap()] {
            let mode = std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o700);
        }
    }
}
