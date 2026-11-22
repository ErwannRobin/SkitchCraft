//! Shared application state.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};

use sc_annotate::FontSet;
use sc_engine::{DecodeOptions, ImageStore};
use sc_folder::{FolderEntry, ThumbCache};
use serde::Serialize;

const DEFAULT_BUDGET_MB: u64 = 1536;
/// A decoded animation and its id.
type KeptAnimation = (u64, Arc<sc_engine::DecodedAnimation>);
/// Decoded animations kept for playback (the one on screen, plus the previous ones for undo / history).
const MAX_ANIMATIONS: usize = 3;
/// Folder listings kept for thumbnails, least recently used dropped first. A PDF opened from a folder makes several
/// listings of its pages while it renders: the folder listing beside it must survive them (or its thumbnails 404).
const MAX_LISTINGS: usize = 32;

/// Counting semaphore used to bound concurrent preloads.
pub struct Semaphore {
    permits: Mutex<usize>,
    cv: Condvar,
}

impl Semaphore {
    pub fn new(n: usize) -> Self {
        Self {
            permits: Mutex::new(n),
            cv: Condvar::new(),
        }
    }
    /// Blocks until a permit is free; the permit is released on drop.
    pub fn acquire(&self) -> Permit<'_> {
        let mut p = self.permits.lock().unwrap_or_else(|e| e.into_inner());
        while *p == 0 {
            p = self.cv.wait(p).unwrap_or_else(|e| e.into_inner());
        }
        *p -= 1;
        Permit(self)
    }
}

pub struct Permit<'a>(&'a Semaphore);

impl Drop for Permit<'_> {
    fn drop(&mut self) {
        *self.0.permits.lock().unwrap_or_else(|e| e.into_inner()) += 1;
        self.0.cv.notify_one();
    }
}

/// `EngineStats` in the contract.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStats {
    pub open_images: usize,
    pub resident_bytes: u64,
    pub budget_bytes: u64,
    pub tiles_served: u64,
    pub avg_tile_ms: f64,
    pub thumbs_served: u64,
    pub avg_thumb_ms: f64,
}

#[derive(Default)]
struct Listings {
    next_id: u64,
    /// Use counter: each listing remembers when it was last added or read.
    tick: u64,
    map: HashMap<u64, (Arc<Vec<FolderEntry>>, u64)>,
}

pub struct AppState {
    pub store: ImageStore,
    pub thumbs: OnceLock<ThumbCache>,
    pub preload_gate: Semaphore,
    fonts: OnceLock<FontSet>,
    listings: Mutex<Listings>,
    /// Animations decoded for playback (GIF / APNG / WebP being annotated), newest last; frames are served by id.
    animations: Mutex<(u64, Vec<KeptAnimation>)>,
    /// Paths passed on the command line at launch; drained by `take_initial_paths`.
    pub initial_paths: Mutex<Vec<String>>,
    /// Pixel limit for decoded and edited images.
    pub max_pixels: u64,
    /// Cancel flag of the running `edit_image` (one at a time); `None` when idle. Each edit gets a
    /// fresh flag, so a `cancel_edit` can only affect the edit that was running when it was issued.
    pub edit: Mutex<Option<Arc<AtomicBool>>>,
    tiles_served: AtomicU64,
    tile_ns: AtomicU64,
    thumbs_served: AtomicU64,
    thumb_ns: AtomicU64,
}

pub fn budget_bytes_from_env() -> u64 {
    std::env::var("SC_MEMORY_BUDGET_MB")
        .ok()
        .and_then(|v| v.trim().parse::<u64>().ok())
        .filter(|&mb| mb > 0)
        .unwrap_or(DEFAULT_BUDGET_MB)
        * 1024
        * 1024
}

impl AppState {
    pub fn new(budget_bytes: u64) -> Self {
        let opts = DecodeOptions::default();
        Self {
            max_pixels: opts.max_pixels,
            edit: Mutex::new(None),
            store: ImageStore::new(budget_bytes, opts),
            thumbs: OnceLock::new(),
            preload_gate: Semaphore::new(2),
            fonts: OnceLock::new(),
            listings: Mutex::new(Listings {
                next_id: 1,
                tick: 0,
                map: HashMap::new(),
            }),
            animations: Mutex::new((1, Vec::new())),
            initial_paths: Mutex::new(Vec::new()),
            tiles_served: AtomicU64::new(0),
            tile_ns: AtomicU64::new(0),
            thumbs_served: AtomicU64::new(0),
            thumb_ns: AtomicU64::new(0),
        }
    }

    pub fn fonts(&self) -> &FontSet {
        self.fonts.get_or_init(FontSet::system)
    }

    /// Keeps a decoded animation and returns its id; only the last few are kept.
    pub fn add_animation(&self, anim: sc_engine::DecodedAnimation) -> u64 {
        let mut a = self.animations.lock().unwrap_or_else(|e| e.into_inner());
        let id = a.0;
        a.0 += 1;
        a.1.push((id, Arc::new(anim)));
        let extra = a.1.len().saturating_sub(MAX_ANIMATIONS);
        a.1.drain(..extra);
        id
    }

    pub fn animation(&self, id: u64) -> Option<Arc<sc_engine::DecodedAnimation>> {
        let a = self.animations.lock().unwrap_or_else(|e| e.into_inner());
        a.1.iter().find(|(i, _)| *i == id).map(|(_, x)| x.clone())
    }

    /// Stores a listing and returns its id; only the most recently used ones are kept.
    pub fn add_listing(&self, entries: Vec<FolderEntry>) -> u64 {
        let mut l = self.listings.lock().unwrap_or_else(|e| e.into_inner());
        let id = l.next_id;
        l.next_id += 1;
        l.tick += 1;
        let tick = l.tick;
        l.map.insert(id, (Arc::new(entries), tick));
        while l.map.len() > MAX_LISTINGS {
            let Some(oldest) = l
                .map
                .iter()
                .min_by_key(|(_, (_, used))| *used)
                .map(|(k, _)| *k)
            else {
                break;
            };
            l.map.remove(&oldest);
        }
        id
    }

    /// The listing, marked as just used.
    pub fn listing(&self, id: u64) -> Option<Arc<Vec<FolderEntry>>> {
        let mut l = self.listings.lock().unwrap_or_else(|e| e.into_inner());
        l.tick += 1;
        let tick = l.tick;
        l.map.get_mut(&id).map(|(entries, used)| {
            *used = tick;
            entries.clone()
        })
    }

    pub fn record_tile(&self, ns: u64) {
        self.tiles_served.fetch_add(1, Ordering::Relaxed);
        self.tile_ns.fetch_add(ns, Ordering::Relaxed);
    }

    pub fn record_thumb(&self, ns: u64) {
        self.thumbs_served.fetch_add(1, Ordering::Relaxed);
        self.thumb_ns.fetch_add(ns, Ordering::Relaxed);
    }

    pub fn stats(&self) -> EngineStats {
        let s = self.store.stats();
        let tiles = self.tiles_served.load(Ordering::Relaxed);
        let thumbs = self.thumbs_served.load(Ordering::Relaxed);
        let avg = |ns: u64, n: u64| {
            if n == 0 {
                0.0
            } else {
                ns as f64 / n as f64 / 1e6
            }
        };
        EngineStats {
            open_images: s.open_images,
            resident_bytes: s.resident_bytes,
            budget_bytes: s.budget_bytes,
            tiles_served: tiles,
            avg_tile_ms: avg(self.tile_ns.load(Ordering::Relaxed), tiles),
            thumbs_served: thumbs,
            avg_thumb_ms: avg(self.thumb_ns.load(Ordering::Relaxed), thumbs),
        }
    }
}
