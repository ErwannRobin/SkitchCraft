use crate::decode::{DecodeOptions, DecodeTimings, Raster, SourceInfo, decode_file};
use crate::error::EngineError;
use crate::pyramid::{LevelInfo, Pyramid, TILE_SIZE};
use serde::Serialize;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Instant, SystemTime};

/// Identifier of an open image; starts at 1 and is never reused.
pub type DocId = u64;

/// Stage timings of an open, in milliseconds.
#[derive(Debug, Clone, Copy, Default)]
pub struct OpenTimings {
    /// Pixel decode.
    pub decode_ms: f64,
    /// Orientation.
    pub orient_ms: f64,
    /// ICC conversion.
    pub color_ms: f64,
    /// Pyramid build.
    pub pyramid_ms: f64,
    /// Whole open.
    pub total_ms: f64,
}

/// A decoded image with its pyramid.
#[derive(Debug)]
pub struct OpenImage {
    /// Document id.
    pub id: DocId,
    /// Canonical path.
    pub path: PathBuf,
    /// Source facts.
    pub info: SourceInfo,
    /// Tile pyramid.
    pub pyramid: Pyramid,
    /// Timings.
    pub timings: OpenTimings,
    /// Display name of a derived image (the file name shown instead of the temp file's).
    pub display_name: Option<String>,
}

/// Timings part of [`ImageSummary`].
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SummaryTimings {
    /// Pixel decode.
    pub decode_ms: f64,
    /// Orientation.
    pub orient_ms: f64,
    /// ICC conversion.
    pub color_ms: f64,
    /// Pyramid build.
    pub pyramid_ms: f64,
    /// Whole open.
    pub total_ms: f64,
}

/// JSON shape returned to the UI (`ImageSummary` in the contract).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageSummary {
    /// Document id.
    pub doc_id: DocId,
    /// Path as UTF-8 (lossy).
    pub path: String,
    /// File name.
    pub file_name: String,
    /// Source format.
    pub format: String,
    /// File size in bytes.
    pub file_size: u64,
    /// Oriented width.
    pub width: u32,
    /// Oriented height.
    pub height: u32,
    /// Tile size.
    pub tile_size: u32,
    /// Pyramid levels.
    pub levels: Vec<LevelInfo>,
    /// EXIF orientation.
    pub exif_orientation: u8,
    /// Profile description.
    pub icc_profile: Option<String>,
    /// Whether a color conversion ran.
    pub color_converted: bool,
    /// Source bits per channel.
    pub source_bit_depth: u8,
    /// Source has alpha.
    pub has_alpha: bool,
    /// Timings.
    pub timings: SummaryTimings,
    /// Pyramid bytes.
    pub memory_bytes: u64,
    /// Served from the store without decoding.
    pub from_cache: bool,
    /// The result of an image edit (backed by a temp file), not an opened file.
    pub derived: bool,
}

impl OpenImage {
    /// Build the UI summary.
    pub fn summary(&self, from_cache: bool) -> ImageSummary {
        let levels = self.pyramid.levels().to_vec();
        let (width, height) = levels.first().map_or((0, 0), |l| (l.width, l.height));
        ImageSummary {
            doc_id: self.id,
            path: self.path.to_string_lossy().into_owned(),
            file_name: self.display_name.clone().unwrap_or_else(|| {
                self.path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default()
            }),
            format: self.info.format.clone(),
            file_size: self.info.file_size,
            width,
            height,
            tile_size: TILE_SIZE,
            levels,
            exif_orientation: self.info.exif_orientation,
            icc_profile: self.info.icc_profile.clone(),
            color_converted: self.info.color_converted,
            source_bit_depth: self.info.source_bit_depth,
            has_alpha: self.info.has_alpha,
            timings: SummaryTimings {
                decode_ms: self.timings.decode_ms,
                orient_ms: self.timings.orient_ms,
                color_ms: self.timings.color_ms,
                pyramid_ms: self.timings.pyramid_ms,
                total_ms: self.timings.total_ms,
            },
            memory_bytes: self.pyramid.memory_bytes(),
            from_cache,
            derived: self.display_name.is_some(),
        }
    }
}

/// Store statistics.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreStats {
    /// Resident images.
    pub open_images: usize,
    /// Pyramid bytes held.
    pub resident_bytes: u64,
    /// Configured budget.
    pub budget_bytes: u64,
}

type Key = (PathBuf, u64, Option<SystemTime>);

#[derive(Clone, Copy, PartialEq, Eq)]
enum LoadState {
    Pending,
    Done,
    Failed,
}

struct LoadCell {
    state: Mutex<LoadState>,
    cv: Condvar,
}

impl LoadCell {
    fn finish(&self, s: LoadState) {
        *lock(&self.state) = s;
        self.cv.notify_all();
    }
    fn wait(&self) {
        let mut g = lock(&self.state);
        while *g == LoadState::Pending {
            g = self.cv.wait(g).unwrap_or_else(|e| e.into_inner());
        }
    }
}

enum Slot {
    Loading(Arc<LoadCell>),
    Ready { img: Arc<OpenImage>, last_used: u64 },
}

#[derive(Default)]
struct Inner {
    slots: HashMap<Key, Slot>,
    by_id: HashMap<DocId, Key>,
    next_id: DocId,
    tick: u64,
    active: Option<DocId>,
    resident: u64,
    /// Derived documents: the lossless temp file they reload from after eviction.
    derived: HashMap<DocId, DerivedMeta>,
    /// Derived documents being reloaded (single-flight).
    reloading: HashMap<DocId, Arc<LoadCell>>,
}

struct DerivedMeta {
    path: PathBuf,
    display_name: String,
}

/// Guards creation and removal of the per-process temp directory.
static DIR_LOCK: Mutex<()> = Mutex::new(());
static DERIVED_SEQ: AtomicU64 = AtomicU64::new(0);

fn derived_dir() -> PathBuf {
    std::env::temp_dir().join(format!("sc-{}", std::process::id()))
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Thread-safe cache of open images with an LRU memory budget.
pub struct ImageStore {
    inner: Mutex<Inner>,
    budget: u64,
    opts: DecodeOptions,
    /// Ticket of the most recently requested `open`.
    latest_open: AtomicU64,
}

/// Result of a raw load: source info, stage timings, pyramid, pyramid build ms.
type Loaded = (SourceInfo, DecodeTimings, Pyramid, f64);

impl ImageStore {
    /// Create a store with a pyramid-bytes budget.
    pub fn new(budget_bytes: u64, opts: DecodeOptions) -> Self {
        Self {
            inner: Mutex::new(Inner {
                next_id: 1,
                ..Inner::default()
            }),
            budget: budget_bytes,
            opts,
            latest_open: AtomicU64::new(0),
        }
    }

    /// Open and mark as active (never evicted). Returns `(image, from_cache)`.
    pub fn open(&self, path: &Path) -> Result<(Arc<OpenImage>, bool), EngineError> {
        let ticket = self.latest_open.fetch_add(1, Ordering::SeqCst) + 1;
        self.load(path, Some(ticket), &|p| self.default_loader(p))?
            .ok_or_else(|| EngineError::Decode("open was skipped".into()))
    }

    /// Open without changing the active image. `Ok(None)` when it would only fit by evicting the active image.
    pub fn preload(&self, path: &Path) -> Result<Option<Arc<OpenImage>>, EngineError> {
        Ok(self
            .load(path, None, &|p| self.default_loader(p))?
            .map(|(img, _)| img))
    }

    /// Look up an open image by id, marking it recently used.
    /// A derived document that was evicted is reloaded from its temp file.
    pub fn get(&self, id: DocId) -> Option<Arc<OpenImage>> {
        loop {
            let (meta, cell) = {
                let mut g = lock(&self.inner);
                let inner = &mut *g;
                if let Some(key) = inner.by_id.get(&id) {
                    inner.tick += 1;
                    let tick = inner.tick;
                    let Some(Slot::Ready { img, last_used }) = inner.slots.get_mut(key) else {
                        return None;
                    };
                    *last_used = tick;
                    let img = img.clone();
                    if inner.derived.contains_key(&id) {
                        inner.active = Some(id);
                    }
                    return Some(img);
                }
                if let Some(cell) = inner.reloading.get(&id) {
                    (None, cell.clone())
                } else {
                    let m = inner.derived.get(&id)?;
                    let meta = (m.path.clone(), m.display_name.clone());
                    let cell = Arc::new(LoadCell {
                        state: Mutex::new(LoadState::Pending),
                        cv: Condvar::new(),
                    });
                    inner.reloading.insert(id, cell.clone());
                    (Some(meta), cell)
                }
            };
            let Some((path, name)) = meta else {
                cell.wait();
                continue;
            };
            let reloaded = self.reload_derived(id, &path, name);
            lock(&self.inner).reloading.remove(&id);
            cell.finish(if reloaded.is_ok() {
                LoadState::Done
            } else {
                LoadState::Failed
            });
            return reloaded.ok();
        }
    }

    /// Registers an edited image as a new document (`derived: true`). It is saved losslessly to a temp
    /// file (deleted by `close` and when the store drops) that the LRU reloads from after eviction,
    /// and becomes the active image.
    pub fn insert_derived(
        &self,
        image: Raster,
        display_name: &str,
    ) -> Result<ImageSummary, EngineError> {
        let expected = u64::from(image.width) * u64::from(image.height) * 4;
        if image.width == 0 || image.height == 0 || image.pixels.len() as u64 != expected {
            return Err(EngineError::Encode(
                "derived image has inconsistent dimensions".into(),
            ));
        }
        let dir = derived_dir();
        let path = dir.join(format!(
            "derived-{}.png",
            DERIVED_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        {
            // Serialized with directory removal so a dropping store cannot delete it under us.
            let _dir = DIR_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            create_private_dir(&dir)?;
            if let Err(e) = write_lossless_png(&path, &image) {
                let _ = std::fs::remove_file(&path);
                return Err(e);
            }
        }
        let started = Instant::now();
        let file_size = std::fs::metadata(&path).map_or(0, |m| m.len());
        let pyramid = Pyramid::build(image);
        let pyramid_ms = started.elapsed().as_secs_f64() * 1000.0;
        let registered = self.register_derived(
            None,
            path.clone(),
            display_name.to_owned(),
            derived_info(file_size),
            pyramid,
            pyramid_ms,
        );
        match registered {
            Ok(img) => Ok(img.summary(false)),
            Err(e) => {
                let _ = std::fs::remove_file(&path);
                Err(e)
            }
        }
    }

    /// Full-resolution pixels of a document (level 0), reloading an evicted derived document.
    pub fn full_image(&self, id: DocId) -> Result<Raster, EngineError> {
        let img = self.get(id).ok_or_else(|| {
            EngineError::Io(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "image is not open",
            ))
        })?;
        img.pyramid
            .level(0)
            .cloned()
            .ok_or_else(|| EngineError::Decode("image has no level 0".into()))
    }

    fn reload_derived(
        &self,
        id: DocId,
        path: &Path,
        display_name: String,
    ) -> Result<Arc<OpenImage>, EngineError> {
        let (raster, info, _) = decode_file(path, &self.opts)?;
        let started = Instant::now();
        let pyramid = Pyramid::build(raster);
        let pyramid_ms = started.elapsed().as_secs_f64() * 1000.0;
        self.register_derived(
            Some(id),
            path.to_path_buf(),
            display_name,
            info,
            pyramid,
            pyramid_ms,
        )
    }

    /// Inserts a derived image under `id` (`None` allocates a new id). If a concurrent reload won,
    /// returns its image instead.
    fn register_derived(
        &self,
        id: Option<DocId>,
        path: PathBuf,
        display_name: String,
        info: SourceInfo,
        pyramid: Pyramid,
        pyramid_ms: f64,
    ) -> Result<Arc<OpenImage>, EngineError> {
        let meta = std::fs::metadata(&path)?;
        let key: Key = (path.clone(), meta.len(), meta.modified().ok());
        let bytes = pyramid.memory_bytes();
        let mut g = lock(&self.inner);
        let inner = &mut *g;
        let is_new = id.is_none();
        let id = id.unwrap_or_else(|| {
            let id = inner.next_id;
            inner.next_id += 1;
            id
        });
        if let Some(Slot::Ready { img, .. }) = inner.by_id.get(&id).and_then(|k| inner.slots.get(k))
        {
            return Ok(img.clone());
        }
        if !is_new && !inner.derived.contains_key(&id) {
            return Err(EngineError::Io(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "image was closed",
            )));
        }
        inner.tick += 1;
        let img = Arc::new(OpenImage {
            id,
            path: path.clone(),
            info,
            pyramid,
            timings: OpenTimings {
                pyramid_ms,
                total_ms: pyramid_ms,
                ..OpenTimings::default()
            },
            display_name: Some(display_name.clone()),
        });
        inner.slots.insert(
            key.clone(),
            Slot::Ready {
                img: img.clone(),
                last_used: inner.tick,
            },
        );
        inner.by_id.insert(id, key);
        inner.resident += bytes;
        inner.derived.insert(id, DerivedMeta { path, display_name });
        inner.active = Some(id);
        self.evict(inner, id);
        Ok(img)
    }

    /// Drop an image from the store.
    pub fn close(&self, id: DocId) {
        let mut g = lock(&self.inner);
        if let Some(key) = g.by_id.remove(&id)
            && let Some(Slot::Ready { img, .. }) = g.slots.remove(&key)
        {
            g.resident = g.resident.saturating_sub(img.pyramid.memory_bytes());
        }
        if g.active == Some(id) {
            g.active = None;
        }
        if let Some(meta) = g.derived.remove(&id) {
            let _ = std::fs::remove_file(meta.path);
        }
    }

    /// Current statistics.
    pub fn stats(&self) -> StoreStats {
        let g = lock(&self.inner);
        StoreStats {
            open_images: g.by_id.len(),
            resident_bytes: g.resident,
            budget_bytes: self.budget,
        }
    }

    fn default_loader(&self, path: &Path) -> Result<Loaded, EngineError> {
        let (raster, info, t) = decode_file(path, &self.opts)?;
        let tp = Instant::now();
        let pyramid = Pyramid::build(raster);
        Ok((info, t, pyramid, tp.elapsed().as_secs_f64() * 1000.0))
    }

    /// `ticket` is `Some` for an activating open; it only takes effect if still the latest request.
    fn load(
        &self,
        path: &Path,
        ticket: Option<u64>,
        loader: &dyn Fn(&Path) -> Result<Loaded, EngineError>,
    ) -> Result<Option<(Arc<OpenImage>, bool)>, EngineError> {
        let canon = dunce::canonicalize(path)?;
        let meta = std::fs::metadata(&canon)?;
        let key: Key = (canon, meta.len(), meta.modified().ok());

        let make_active = ticket.is_some();
        let cell = loop {
            let mut g = lock(&self.inner);
            let inner = &mut *g;
            inner.tick += 1;
            let tick = inner.tick;
            match inner.slots.get_mut(&key) {
                Some(Slot::Ready { img, last_used }) => {
                    *last_used = tick;
                    let img = img.clone();
                    if self.is_latest(ticket) {
                        inner.active = Some(img.id);
                    }
                    return Ok(Some((img, true)));
                }
                Some(Slot::Loading(cell)) => {
                    let cell = cell.clone();
                    drop(g);
                    cell.wait();
                }
                None => {
                    let cell = Arc::new(LoadCell {
                        state: Mutex::new(LoadState::Pending),
                        cv: Condvar::new(),
                    });
                    inner.slots.insert(key.clone(), Slot::Loading(cell.clone()));
                    break cell;
                }
            }
        };

        // Decode without holding the store lock.
        let started = Instant::now();
        let built = catch_unwind(AssertUnwindSafe(|| loader(&key.0))).unwrap_or_else(|_| {
            Err(EngineError::Decode(
                "decoder panicked while loading image".into(),
            ))
        });
        let (info, t, pyramid, pyramid_ms) = match built {
            Ok(v) => v,
            Err(e) => {
                lock(&self.inner).slots.remove(&key);
                cell.finish(LoadState::Failed);
                return Err(e);
            }
        };
        let bytes = pyramid.memory_bytes();

        let mut g = lock(&self.inner);
        let inner = &mut *g;
        if !make_active {
            let active_bytes = inner
                .active
                .and_then(|id| inner.by_id.get(&id))
                .and_then(|k| match inner.slots.get(k) {
                    Some(Slot::Ready { img, .. }) => Some(img.pyramid.memory_bytes()),
                    _ => None,
                })
                .unwrap_or(0);
            if active_bytes + bytes > self.budget {
                inner.slots.remove(&key);
                drop(g);
                cell.finish(LoadState::Failed);
                return Ok(None);
            }
        }
        let id = inner.next_id;
        inner.next_id += 1;
        inner.tick += 1;
        let img = Arc::new(OpenImage {
            id,
            path: key.0.clone(),
            info,
            pyramid,
            timings: OpenTimings {
                decode_ms: t.decode_ms,
                orient_ms: t.orient_ms,
                color_ms: t.color_ms,
                pyramid_ms,
                total_ms: started.elapsed().as_secs_f64() * 1000.0,
            },
            display_name: None,
        });
        inner.slots.insert(
            key.clone(),
            Slot::Ready {
                img: img.clone(),
                last_used: inner.tick,
            },
        );
        inner.by_id.insert(id, key);
        inner.resident += bytes;
        if self.is_latest(ticket) {
            inner.active = Some(id);
        }
        self.evict(inner, id);
        drop(g);
        cell.finish(LoadState::Done);
        Ok(Some((img, false)))
    }

    fn is_latest(&self, ticket: Option<u64>) -> bool {
        ticket.is_some_and(|t| self.latest_open.load(Ordering::SeqCst) == t)
    }

    /// Evict LRU images (never the active one, nor `keep`) until within budget.
    fn evict(&self, inner: &mut Inner, keep: DocId) {
        while inner.resident > self.budget {
            let victim = inner
                .slots
                .iter()
                .filter_map(|(k, s)| match s {
                    Slot::Ready { img, last_used }
                        if Some(img.id) != inner.active && img.id != keep =>
                    {
                        Some((*last_used, k.clone(), img.id))
                    }
                    _ => None,
                })
                .min_by_key(|(t, _, _)| *t);
            let Some((_, key, id)) = victim else { break };
            if let Some(Slot::Ready { img, .. }) = inner.slots.remove(&key) {
                inner.resident = inner.resident.saturating_sub(img.pyramid.memory_bytes());
            }
            inner.by_id.remove(&id);
        }
    }
}

impl ImageStore {
    /// Deletes every derived temp file (best effort). Call at exit, where `Drop` may never run.
    pub fn remove_derived_files(&self) {
        let g = lock(&self.inner);
        for meta in g.derived.values() {
            let _ = std::fs::remove_file(&meta.path);
        }
        // Succeeds only when no other store of this process still has files in it.
        let _dir = DIR_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _ = std::fs::remove_dir(derived_dir());
    }

    /// Removes `sc-<pid>` temp directories left by processes that are no longer running (best effort). Safe
    /// while stores are in use: the directory with the id of this process is never touched, whoever made it.
    pub fn purge_stale_temp_dirs() {
        Self::purge_stale_dirs_in(&std::env::temp_dir());
    }

    fn purge_stale_dirs_in(temp: &Path) {
        let Ok(entries) = std::fs::read_dir(temp) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(pid) = name
                .to_str()
                .and_then(|n| n.strip_prefix("sc-"))
                .and_then(|p| p.parse::<u32>().ok())
            else {
                continue;
            };
            let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
            if is_dir && pid != std::process::id() && !process_alive(pid) {
                let _ = std::fs::remove_dir_all(entry.path());
            }
        }
    }
}

#[cfg(unix)]
fn process_alive(pid: u32) -> bool {
    std::process::Command::new("kill")
        .args(["-0", &pid.to_string()])
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

#[cfg(windows)]
fn process_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{
        CloseHandle, ERROR_INVALID_PARAMETER, GetLastError, STILL_ACTIVE,
    };
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    // SAFETY: plain Win32 calls; the handle is checked and closed before returning.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            // No such process → ERROR_INVALID_PARAMETER; any other error (access denied) means it exists.
            return GetLastError() != ERROR_INVALID_PARAMETER;
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(handle, &mut code) != 0;
        CloseHandle(handle);
        !ok || code == STILL_ACTIVE as u32
    }
}

/// Without a liveness probe, assume alive so nothing live is ever deleted.
#[cfg(not(any(unix, windows)))]
fn process_alive(_pid: u32) -> bool {
    true
}

impl Drop for ImageStore {
    fn drop(&mut self) {
        self.remove_derived_files();
    }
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

fn derived_info(file_size: u64) -> SourceInfo {
    SourceInfo {
        format: "png".into(),
        file_size,
        exif_orientation: 1,
        icc_profile: None,
        color_converted: false,
        source_bit_depth: 8,
        has_alpha: true,
    }
}

fn write_lossless_png(path: &Path, raster: &Raster) -> Result<(), EngineError> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use image::{ExtendedColorType, ImageEncoder};
    let file = std::io::BufWriter::new(
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)?,
    );
    PngEncoder::new_with_quality(file, CompressionType::Fast, FilterType::Sub).write_image(
        &raster.pixels,
        raster.width,
        raster.height,
        ExtendedColorType::Rgba8,
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    fn fake(name: &str) -> Loaded {
        let info = SourceInfo {
            format: "png".into(),
            file_size: 0,
            exif_orientation: 1,
            icc_profile: None,
            color_converted: false,
            source_bit_depth: 8,
            has_alpha: false,
        };
        let raster = Raster {
            width: 2,
            height: 2,
            pixels: vec![name.len() as u8; 16],
        };
        (info, DecodeTimings::default(), Pyramid::build(raster), 0.0)
    }

    fn touch(dir: &Path, name: &str) -> PathBuf {
        let p = dir.join(name);
        std::fs::write(&p, name).unwrap();
        p
    }

    #[test]
    fn panicking_loader_does_not_hang_later_opens() {
        let dir = tempfile::tempdir().unwrap();
        let path = touch(dir.path(), "a.png");
        let store = Arc::new(ImageStore::new(1 << 30, DecodeOptions::default()));
        let (tx, rx) = mpsc::channel();
        let s = store.clone();
        std::thread::spawn(move || {
            let boom = |_: &Path| -> Result<Loaded, EngineError> { panic!("boom") };
            let t1 = s.latest_open.fetch_add(1, Ordering::SeqCst) + 1;
            let r1 = s.load(&path, Some(t1), &boom).is_err();
            let t2 = s.latest_open.fetch_add(1, Ordering::SeqCst) + 1;
            let r2 = s.load(&path, Some(t2), &boom).is_err();
            let _ = tx.send((r1, r2));
        });
        let (r1, r2) = rx.recv_timeout(Duration::from_secs(10)).expect("hung");
        assert!(r1 && r2);
    }

    #[test]
    fn latest_requested_open_stays_active() {
        let dir = tempfile::tempdir().unwrap();
        let a = touch(dir.path(), "a.png");
        let b = touch(dir.path(), "bb.png");
        let store = Arc::new(ImageStore::new(1 << 30, DecodeOptions::default()));
        let (a_started_tx, a_started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel::<()>();
        let s = store.clone();
        let a2 = a.clone();
        let ha = std::thread::spawn(move || {
            let t = s.latest_open.fetch_add(1, Ordering::SeqCst) + 1;
            let slow = move |_: &Path| -> Result<Loaded, EngineError> {
                a_started_tx.send(()).unwrap();
                release_rx.recv_timeout(Duration::from_secs(10)).unwrap();
                Ok(fake("a"))
            };
            s.load(&a2, Some(t), &slow).unwrap().unwrap().0.id
        });
        a_started_rx.recv_timeout(Duration::from_secs(10)).unwrap();
        let tb = store.latest_open.fetch_add(1, Ordering::SeqCst) + 1;
        let b_id = store
            .load(&b, Some(tb), &|_| Ok(fake("bb")))
            .unwrap()
            .unwrap()
            .0
            .id;
        release_tx.send(()).unwrap();
        let a_id = ha.join().unwrap();
        assert_ne!(a_id, b_id);
        assert_eq!(lock(&store.inner).active, Some(b_id));
    }

    fn gradient(w: u32, h: u32) -> Raster {
        let mut pixels = Vec::new();
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&[x as u8, y as u8, (x * y) as u8, (x + y) as u8]);
            }
        }
        Raster {
            width: w,
            height: h,
            pixels,
        }
    }

    #[test]
    fn derived_roundtrips_and_close_deletes_temp_file() {
        let store = ImageStore::new(1 << 30, DecodeOptions::default());
        let src = gradient(300, 200);
        let s = store.insert_derived(src.clone(), "edited.png").unwrap();
        assert!(s.derived);
        assert_eq!(
            (s.file_name.as_str(), s.width, s.height),
            ("edited.png", 300, 200)
        );
        let json = serde_json::to_value(&s).unwrap();
        assert_eq!(json["derived"], true);
        let img = store.get(s.doc_id).unwrap();
        let tile = img.pyramid.tile_rgba(0, 0, 0).unwrap();
        assert_eq!(&tile[..4], &src.pixels[..4]);
        assert_eq!(store.full_image(s.doc_id).unwrap().pixels, src.pixels);
        let path = img.path.clone();
        assert!(path.exists());
        store.close(s.doc_id);
        assert!(!path.exists());
        assert!(store.get(s.doc_id).is_none());
    }

    #[test]
    fn evicted_derived_reloads_from_temp_file() {
        // Budget fits a single 300x200 pyramid, so the second insert evicts the first.
        let store = ImageStore::new(400_000, DecodeOptions::default());
        let a = gradient(300, 200);
        let sa = store.insert_derived(a.clone(), "a.png").unwrap();
        let sb = store.insert_derived(gradient(301, 200), "b.png").unwrap();
        assert!(!lock(&store.inner).by_id.contains_key(&sa.doc_id));
        assert_eq!(store.full_image(sa.doc_id).unwrap().pixels, a.pixels);
        assert!(store.get(sa.doc_id).unwrap().summary(true).derived);
        store.close(sa.doc_id);
        store.close(sb.doc_id);
    }

    #[test]
    fn drop_removes_derived_files() {
        let store = ImageStore::new(1 << 30, DecodeOptions::default());
        let s = store.insert_derived(gradient(8, 8), "x.png").unwrap();
        let path = PathBuf::from(&s.path);
        assert!(path.exists());
        drop(store);
        assert!(!path.exists());
    }

    #[test]
    fn rejects_inconsistent_derived() {
        let store = ImageStore::new(1 << 30, DecodeOptions::default());
        let bad = Raster {
            width: 2,
            height: 2,
            pixels: vec![0; 3],
        };
        assert!(store.insert_derived(bad, "x").is_err());
    }

    #[test]
    fn parallel_gets_of_evicted_derived_reload_once_and_activate() {
        let store = Arc::new(ImageStore::new(400_000, DecodeOptions::default()));
        let sa = store.insert_derived(gradient(300, 200), "a.png").unwrap();
        store.insert_derived(gradient(301, 200), "b.png").unwrap();
        let handles: Vec<_> = (0..6)
            .map(|_| {
                let s = store.clone();
                let id = sa.doc_id;
                std::thread::spawn(move || s.get(id).unwrap())
            })
            .collect();
        let imgs: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
        assert!(imgs.iter().all(|i| Arc::ptr_eq(i, &imgs[0])));
        assert_eq!(lock(&store.inner).active, Some(sa.doc_id));
    }

    #[cfg(unix)]
    #[test]
    fn temp_dir_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let store = ImageStore::new(1 << 30, DecodeOptions::default());
        let s = store.insert_derived(gradient(4, 4), "x.png").unwrap();
        let dir = Path::new(&s.path).parent().unwrap();
        assert_eq!(dir.metadata().unwrap().permissions().mode() & 0o777, 0o700);
    }

    #[test]
    fn purges_only_dead_process_dirs() {
        let dead = std::env::temp_dir().join("sc-4000000");
        std::fs::create_dir_all(&dead).unwrap();
        ImageStore::purge_stale_temp_dirs();
        assert!(!dead.exists());
    }

    #[test]
    fn purge_keeps_live_processes_and_other_names() {
        let temp = tempfile::tempdir().unwrap();
        let mut kept = vec![
            format!("sc-{}", std::process::id()),
            "sc-test-4000000".into(),
            "sc-".into(),
            "4000000".into(),
        ];
        #[cfg(unix)]
        kept.push(format!("sc-{}", std::os::unix::process::parent_id()));
        for name in kept.iter().map(String::as_str).chain(["sc-4000000"]) {
            std::fs::create_dir(temp.path().join(name)).unwrap();
            std::fs::write(temp.path().join(name).join("derived-0.png"), b"x").unwrap();
        }
        // a file is not a run's directory
        std::fs::write(temp.path().join("sc-4000001"), b"x").unwrap();
        ImageStore::purge_stale_dirs_in(temp.path());
        for name in &kept {
            assert!(
                temp.path().join(name).join("derived-0.png").exists(),
                "{name}"
            );
        }
        assert!(temp.path().join("sc-4000001").exists());
        assert!(!temp.path().join("sc-4000000").exists());
    }

    #[test]
    fn purge_leaves_the_edits_of_this_run() {
        let store = ImageStore::new(1 << 30, DecodeOptions::default());
        let purge = std::thread::spawn(ImageStore::purge_stale_temp_dirs);
        let s = store.insert_derived(gradient(4, 4), "x.png").unwrap();
        purge.join().unwrap();
        ImageStore::purge_stale_temp_dirs();
        assert!(Path::new(&s.path).exists());
    }
}
