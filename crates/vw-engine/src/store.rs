use crate::decode::{DecodeOptions, DecodeTimings, SourceInfo, decode_file};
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
}

impl OpenImage {
    /// Build the UI summary.
    pub fn summary(&self, from_cache: bool) -> ImageSummary {
        let levels = self.pyramid.levels().to_vec();
        let (width, height) = levels.first().map_or((0, 0), |l| (l.width, l.height));
        ImageSummary {
            doc_id: self.id,
            path: self.path.to_string_lossy().into_owned(),
            file_name: self
                .path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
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
    pub fn get(&self, id: DocId) -> Option<Arc<OpenImage>> {
        let mut g = lock(&self.inner);
        let inner = &mut *g;
        inner.tick += 1;
        let tick = inner.tick;
        let key = inner.by_id.get(&id)?;
        match inner.slots.get_mut(key)? {
            Slot::Ready { img, last_used } => {
                *last_used = tick;
                Some(img.clone())
            }
            Slot::Loading(_) => None,
        }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decode::Raster;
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
}
