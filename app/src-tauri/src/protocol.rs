//! `sc` URI protocol: raw RGBA tiles and cached thumbnails, addressed by ids only.

use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use crate::state::AppState;

pub const THUMB_SIDE: u32 = 256;
const THUMB_WORKERS: usize = 4;

/// A protocol response before it is turned into an HTTP response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

impl Reply {
    fn text(status: u16, msg: impl Into<String>) -> Self {
        Self {
            status,
            content_type: "text/plain; charset=utf-8",
            body: msg.into().into_bytes(),
        }
    }
    fn bad_request(msg: impl Into<String>) -> Self {
        Self::text(400, msg)
    }
    fn not_found(msg: impl Into<String>) -> Self {
        Self::text(404, msg)
    }
}

pub fn is_thumb_path(path: &str) -> bool {
    path.starts_with("/thumb/")
}

fn nums<const N: usize>(parts: &[&str]) -> Option<[u64; N]> {
    if parts.len() != N {
        return None;
    }
    let mut out = [0u64; N];
    for (o, p) in out.iter_mut().zip(parts) {
        *o = p.parse().ok()?;
    }
    Some(out)
}

/// Routes a request path to a reply. Blocking; never call on the main thread.
pub fn route(state: &AppState, path: &str) -> Reply {
    let mut segs = path.trim_start_matches('/').split('/');
    match segs.next() {
        Some("tile") => {
            let rest: Vec<&str> = segs.collect();
            match nums::<4>(&rest) {
                Some([doc, level, col, row]) => tile(state, doc, level, col, row),
                None => Reply::bad_request("expected /tile/{docId}/{level}/{col}/{row}"),
            }
        }
        Some("thumb") => {
            let rest: Vec<&str> = segs.collect();
            match nums::<2>(&rest) {
                Some([listing, index]) => thumb(state, listing, index),
                None => Reply::bad_request("expected /thumb/{listingId}/{index}"),
            }
        }
        Some("frame") => {
            let rest: Vec<&str> = segs.collect();
            match nums::<2>(&rest) {
                Some([anim, index]) => frame(state, anim, index),
                None => Reply::bad_request("expected /frame/{animationId}/{index}"),
            }
        }
        _ => Reply::not_found("unknown route"),
    }
}

/// One frame of a decoded animation, raw RGBA at the animation's frame size.
fn frame(state: &AppState, anim: u64, index: u64) -> Reply {
    let Some(a) = state.animation(anim) else {
        return Reply::not_found("no such animation");
    };
    match usize::try_from(index).ok().and_then(|i| a.frames.get(i)) {
        Some(f) => Reply {
            status: 200,
            content_type: "application/octet-stream",
            body: f.as_raw().clone(),
        },
        None => Reply::not_found("no such frame"),
    }
}

fn tile(state: &AppState, doc: u64, level: u64, col: u64, row: u64) -> Reply {
    let (Ok(level), Ok(col), Ok(row)) = (
        usize::try_from(level),
        u32::try_from(col),
        u32::try_from(row),
    ) else {
        return Reply::bad_request("tile coordinates out of range");
    };
    let Some(img) = state.store.get(doc) else {
        return Reply::not_found("no such document");
    };
    let t = Instant::now();
    match img.pyramid.tile_rgba(level, col, row) {
        Some(body) => {
            state.record_tile(t.elapsed().as_nanos() as u64);
            Reply {
                status: 200,
                content_type: "application/octet-stream",
                body,
            }
        }
        None => Reply::not_found("no such tile"),
    }
}

fn thumb(state: &AppState, listing: u64, index: u64) -> Reply {
    let Some(entries) = state.listing(listing) else {
        return Reply::not_found("no such listing");
    };
    let Some(entry) = usize::try_from(index).ok().and_then(|i| entries.get(i)) else {
        return Reply::not_found("no such entry");
    };
    let Some(cache) = state.thumbs.get() else {
        return Reply::text(500, "thumbnail cache unavailable");
    };
    let t = Instant::now();
    let result = cache.get_or_create(entry, THUMB_SIDE, || {
        sc_engine::thumbnail(std::path::Path::new(&entry.path), THUMB_SIDE)
            .map(|e| (e.bytes, e.mime))
    });
    match result {
        Ok((body, mime)) => {
            state.record_thumb(t.elapsed().as_nanos() as u64);
            Reply {
                status: 200,
                content_type: mime,
                body,
            }
        }
        Err(e) => Reply::text(500, e.to_string()),
    }
}

/// Fixed pool for thumbnail generation (bounds decode memory).
pub struct ThumbPool {
    tx: mpsc::Sender<Box<dyn FnOnce() + Send>>,
}

impl ThumbPool {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<Box<dyn FnOnce() + Send>>();
        let rx = Arc::new(Mutex::new(rx));
        for i in 0..THUMB_WORKERS {
            let rx = rx.clone();
            let _ = std::thread::Builder::new()
                .name(format!("sc-thumb-{i}"))
                .spawn(move || {
                    loop {
                        let job = rx.lock().unwrap_or_else(|e| e.into_inner()).recv();
                        match job {
                            Ok(job) => job(),
                            Err(_) => break,
                        }
                    }
                });
        }
        Self { tx }
    }

    pub fn execute(&self, job: impl FnOnce() + Send + 'static) {
        let _ = self.tx.send(Box::new(job));
    }
}

impl Default for ThumbPool {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sc_engine::{ExportFormat, Raster, TILE_SIZE};
    use sc_folder::{SortKey, ThumbCache};

    fn make_image(dir: &std::path::Path, name: &str, w: u32, h: u32) -> std::path::PathBuf {
        let mut pixels = Vec::with_capacity((w * h * 4) as usize);
        for y in 0..h {
            for x in 0..w {
                pixels.extend_from_slice(&[(x % 256) as u8, (y % 256) as u8, 77, 255]);
            }
        }
        let bytes = sc_engine::encode(
            &Raster {
                width: w,
                height: h,
                pixels,
            },
            ExportFormat::Png,
        )
        .unwrap();
        let p = dir.join(name);
        std::fs::write(&p, bytes).unwrap();
        p
    }

    fn state_with(dir: &std::path::Path) -> AppState {
        let s = AppState::new(256 * 1024 * 1024);
        let _ = s
            .thumbs
            .set(ThumbCache::open(dir.join("thumbs"), 1 << 24).unwrap());
        s
    }

    #[test]
    fn serves_tiles_with_edge_sizes() {
        let dir = tempfile::tempdir().unwrap();
        let (w, h) = (TILE_SIZE + 100, 60);
        let p = make_image(dir.path(), "a.png", w, h);
        let state = state_with(dir.path());
        let (img, _) = state.store.open(&p).unwrap();
        let id = img.id;

        let r = route(&state, &format!("/tile/{id}/0/0/0"));
        assert_eq!(
            (r.status, r.content_type),
            (200, "application/octet-stream")
        );
        assert_eq!(r.body.len() as u32, TILE_SIZE * h * 4);
        assert_eq!(&r.body[..4], &[0, 0, 77, 255]);

        let r = route(&state, &format!("/tile/{id}/0/1/0"));
        assert_eq!(r.status, 200);
        assert_eq!(r.body.len() as u32, 100 * h * 4);
        assert_eq!(r.body[0], (TILE_SIZE % 256) as u8);
        assert_eq!(state.stats().tiles_served, 2);
    }

    #[test]
    fn rejects_bad_requests() {
        let dir = tempfile::tempdir().unwrap();
        let p = make_image(dir.path(), "a.png", 32, 32);
        let state = state_with(dir.path());
        let (img, _) = state.store.open(&p).unwrap();
        let id = img.id;

        assert_eq!(route(&state, "/tile/999/0/0/0").status, 404);
        assert_eq!(route(&state, &format!("/tile/{id}/0/5/0")).status, 404);
        assert_eq!(route(&state, &format!("/tile/{id}/99/0/0")).status, 404);
        assert_eq!(route(&state, "/tile/1/0/0").status, 400);
        assert_eq!(route(&state, "/tile/a/b/c/d").status, 400);
        assert_eq!(route(&state, "/tile/1/0/0/-1").status, 400);
        assert_eq!(route(&state, "/thumb/x/1").status, 400);
        assert_eq!(route(&state, "/thumb/1/1").status, 404);
        assert_eq!(route(&state, "/nope").status, 404);
        assert_eq!(route(&state, "/").status, 404);
        assert_eq!(route(&state, "/tile/1000/0/0/0").status, 404);
        let t = route(&state, "/nope");
        assert!(t.content_type.starts_with("text/plain"));
    }

    #[test]
    fn serves_thumbnails_and_caches_them() {
        let dir = tempfile::tempdir().unwrap();
        let photos = dir.path().join("photos");
        std::fs::create_dir(&photos).unwrap();
        make_image(&photos, "a.png", 600, 300);
        make_image(&photos, "b.png", 40, 40);
        let state = state_with(dir.path());
        let entries = sc_folder::scan(&photos, SortKey::Name).unwrap();
        let listing = state.add_listing(entries);

        let r = route(&state, &format!("/thumb/{listing}/0"));
        assert_eq!((r.status, r.content_type), (200, "image/png"));
        let decoded = image_dims(&r.body);
        assert_eq!(decoded, (256, 128));
        // Second request is served from the disk cache with identical bytes.
        assert_eq!(route(&state, &format!("/thumb/{listing}/0")).body, r.body);
        assert_eq!(route(&state, &format!("/thumb/{listing}/1")).status, 200);
        assert_eq!(route(&state, &format!("/thumb/{listing}/2")).status, 404);
        assert_eq!(state.stats().thumbs_served, 3);
    }

    fn image_dims(png: &[u8]) -> (u32, u32) {
        let (r, _, _) = sc_engine::decode_bytes(png, &sc_engine::DecodeOptions::default()).unwrap();
        (r.width, r.height)
    }

    #[test]
    fn keeps_only_recently_used_listings() {
        let state = AppState::new(1 << 20);
        let folder = state.add_listing(vec![]);
        let mut ids = vec![];
        for _ in 0..40 {
            ids.push(state.add_listing(vec![]));
            // the folder strip keeps asking for its thumbnails while a PDF's page listings come and go
            assert!(state.listing(folder).is_some());
        }
        assert!(state.listing(ids[0]).is_none());
        assert!(state.listing(ids[8]).is_none());
        assert!(state.listing(ids[9]).is_some());
        assert!(state.listing(ids[39]).is_some());
    }
}
