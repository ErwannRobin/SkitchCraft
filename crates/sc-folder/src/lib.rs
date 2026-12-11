//! Folder scanning, sorting, sibling navigation and thumbnail disk cache.
//! Contract: docs/phase0/prototype-architecture.md

use std::cmp::Ordering;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

mod dimensions;
mod watch;
pub use dimensions::read_dimensions;
pub use watch::{Change, ChangeKind, DEBOUNCE, Watcher};

/// File extensions a folder listing shows (lowercase, without the dot): the images the engine can open,
/// plus `pdf` (listed so a folder's documents sit beside its pictures; the engine does not decode them,
/// the UI draws their first page and opens them as a document).
/// HEIC / HEIF and camera RAW are listed on every system; where the system cannot decode them (Linux, Windows without
/// Microsoft's extensions) the engine says so when they are opened (RAW still shows its embedded preview).
pub const SUPPORTED_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "svg", "svgz", "ora", "pdf", "ico",
    "tga", "exr", "hdr", "qoi", "jxl", "psd", "xcf", "heic", "heif", "hif", "dng", "cr2", "cr3",
    "crw", "nef", "nrw", "arw", "srf", "sr2", "raf", "orf", "rw2", "rwl", "pef", "srw", "x3f",
    "erf", "3fr", "fff", "iiq", "mos", "mef", "mrw", "kdc", "dcr",
];

/// Version of the thumbnail cache key scheme. Bump to invalidate every cached thumbnail.
pub const CACHE_VERSION: u32 = 1;

/// One regular file in a scanned folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    /// Full path to the file, as a UTF-8 string.
    pub path: String,
    /// File name (last path component).
    pub name: String,
    /// File size in bytes.
    pub size: u64,
    /// Modification time in milliseconds since the UNIX epoch (0 if unavailable).
    pub modified_ms: i64,
    /// Pixel width, read from the file header only for [`SortKey::Dimensions`] (`None` otherwise or when unreadable).
    pub width: Option<u32>,
    /// Pixel height; see [`FolderEntry::width`].
    pub height: Option<u32>,
}

impl FolderEntry {
    /// Pixel count when both sides are known.
    fn pixels(&self) -> Option<u64> {
        Some(u64::from(self.width?) * u64::from(self.height?))
    }
}

/// Ordering used when listing a folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SortKey {
    /// Natural, case-insensitive file name order.
    Name,
    /// Newest first, ties broken by name.
    Modified,
    /// Largest first, ties broken by name.
    Size,
    /// Fewest pixels first (width x height), ties broken by name; unknown sizes last.
    Dimensions,
}

/// Returns true when the path's extension is one of [`SUPPORTED_EXTENSIONS`] (case-insensitive).
pub fn is_supported(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            SUPPORTED_EXTENSIONS.contains(&lower.as_str())
        })
        .unwrap_or(false)
}

/// Lists the supported image files directly inside `dir`, sorted by `sort`.
///
/// Non-recursive. Only regular files are kept (symlinks to files are followed).
/// Names starting with `.`, non-UTF-8 names and unsupported extensions are skipped.
/// Entries that cannot be read are skipped rather than failing the whole scan.
pub fn scan(dir: &Path, sort: SortKey) -> io::Result<Vec<FolderEntry>> {
    let mut entries = Vec::new();
    for dir_entry in fs::read_dir(dir)? {
        let Ok(dir_entry) = dir_entry else { continue };
        let Ok(name) = dir_entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let path = dir_entry.path();
        if !is_supported(&path) {
            continue;
        }
        // `fs::metadata` follows symlinks; broken links fail here and are skipped.
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(path_string) = path.into_os_string().into_string() else {
            continue;
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .and_then(|d| i64::try_from(d.as_millis()).ok())
            .unwrap_or(0);
        entries.push(FolderEntry {
            path: path_string,
            name,
            size: meta.len(),
            modified_ms,
            width: None,
            height: None,
        });
    }

    if sort == SortKey::Dimensions {
        dimensions::fill(&mut entries);
    }
    sort_entries(&mut entries, sort);
    Ok(entries)
}

/// Sorts `entries` in place by `sort`. [`SortKey::Dimensions`] uses the `width` and `height` already
/// set on the entries (`scan` fills them); entries without both sort last.
pub fn sort_entries(entries: &mut [FolderEntry], sort: SortKey) {
    entries.sort_by(|a, b| match sort {
        SortKey::Name => natord::compare_ignore_case(&a.name, &b.name),
        SortKey::Modified => b
            .modified_ms
            .cmp(&a.modified_ms)
            .then_with(|| natord::compare_ignore_case(&a.name, &b.name)),
        SortKey::Size => b
            .size
            .cmp(&a.size)
            .then_with(|| natord::compare_ignore_case(&a.name, &b.name)),
        SortKey::Dimensions => match (a.pixels(), b.pixels()) {
            (Some(x), Some(y)) => x.cmp(&y),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => Ordering::Equal,
        }
        .then_with(|| natord::compare_ignore_case(&a.name, &b.name)),
    });
}

/// Builds entries for explicit file paths, in the given order (or sorted when `sort` is given).
///
/// Missing paths, folders, unsupported extensions, non-UTF-8 paths and repeated paths are dropped.
pub fn entries_for_paths<P: AsRef<Path>>(paths: &[P], sort: Option<SortKey>) -> Vec<FolderEntry> {
    let mut seen = std::collections::HashSet::new();
    let mut entries = Vec::new();
    for p in paths {
        let path = p.as_ref();
        if !is_supported(path) {
            continue;
        }
        let Ok(meta) = fs::metadata(path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(path_string) = path.to_str() else {
            continue;
        };
        if !seen.insert(path_string.to_owned()) {
            continue;
        }
        entries.push(FolderEntry {
            path: path_string.to_owned(),
            name: name.to_owned(),
            size: meta.len(),
            modified_ms: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .and_then(|d| i64::try_from(d.as_millis()).ok())
                .unwrap_or(0),
            width: None,
            height: None,
        });
    }
    if sort == Some(SortKey::Dimensions) {
        dimensions::fill(&mut entries);
    }
    if let Some(sort) = sort {
        sort_entries(&mut entries, sort);
    }
    entries
}

/// Scans the parent folder of `file` and returns the sorted entries plus the index of `file`.
///
/// The index is `None` when `file` is not a listed image (for example, it is unsupported).
/// Paths are compared after canonicalization. Returns an error if `file` does not exist.
pub fn siblings(file: &Path, sort: SortKey) -> io::Result<(Vec<FolderEntry>, Option<usize>)> {
    let parent = match file.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let target = dunce::canonicalize(file)?;
    let entries = scan(parent, sort)?;
    let index = entries.iter().position(|e| {
        dunce::canonicalize(&e.path)
            .map(|canon| canon == target)
            .unwrap_or(false)
    });
    Ok((entries, index))
}

/// Disk cache of generated thumbnails, bounded by `max_bytes` through [`ThumbCache::prune`].
///
/// Files are named `<key>.jpg` or `<key>.png`.
#[derive(Debug, Clone)]
pub struct ThumbCache {
    dir: PathBuf,
    max_bytes: u64,
}

/// Monotonic counter that keeps temporary file names unique within the process.
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

impl ThumbCache {
    /// Opens (creating if needed) the cache directory. On Unix the directory is set to mode 0700.
    pub fn open(dir: impl Into<PathBuf>, max_bytes: u64) -> io::Result<Self> {
        let dir = dir.into();
        fs::create_dir_all(&dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
        }
        Ok(Self { dir, max_bytes })
    }

    /// Stable hex digest (blake3) of `path|size|modified_ms|max_side|CACHE_VERSION`.
    pub fn key(entry: &FolderEntry, max_side: u32) -> String {
        let material = format!(
            "{}|{}|{}|{}|{}",
            entry.path, entry.size, entry.modified_ms, max_side, CACHE_VERSION
        );
        blake3::hash(material.as_bytes()).to_hex().to_string()
    }

    /// Returns the cached thumbnail bytes and their mime type, if present and readable.
    pub fn get(&self, entry: &FolderEntry, max_side: u32) -> Option<(Vec<u8>, &'static str)> {
        let key = Self::key(entry, max_side);
        for (ext, mime) in [("jpg", "image/jpeg"), ("png", "image/png")] {
            let path = self.dir.join(format!("{key}.{ext}"));
            if let Ok(bytes) = fs::read(&path) {
                // Best-effort recency marker so prune evicts least recently used first.
                if let Ok(f) = fs::File::options().write(true).open(&path) {
                    let _ = f.set_modified(std::time::SystemTime::now());
                }
                return Some((bytes, mime));
            }
        }
        None
    }

    /// Stores a thumbnail atomically (temp file in the same directory, then rename).
    ///
    /// `mime` must be `image/jpeg` or `image/png`; anything else is `InvalidInput`.
    pub fn put(
        &self,
        entry: &FolderEntry,
        max_side: u32,
        bytes: &[u8],
        mime: &str,
    ) -> io::Result<()> {
        let ext = match mime {
            "image/jpeg" => "jpg",
            "image/png" => "png",
            _ => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "unsupported thumbnail mime",
                ));
            }
        };
        let key = Self::key(entry, max_side);
        let final_path = self.dir.join(format!("{key}.{ext}"));
        let counter = TEMP_COUNTER.fetch_add(1, AtomicOrdering::Relaxed);
        let temp_path = self
            .dir
            .join(format!(".tmp-{key}-{}-{counter}", std::process::id()));
        if let Err(e) = fs::write(&temp_path, bytes) {
            let _ = fs::remove_file(&temp_path);
            return Err(e);
        }
        if let Err(e) = fs::rename(&temp_path, &final_path) {
            let _ = fs::remove_file(&temp_path);
            return Err(e);
        }
        Ok(())
    }

    /// Returns the cached thumbnail, or calls `generate` once and stores its result.
    ///
    /// Cache read and write failures are ignored; only the error from `generate` is returned.
    pub fn get_or_create<E>(
        &self,
        entry: &FolderEntry,
        max_side: u32,
        generate: impl FnOnce() -> Result<(Vec<u8>, &'static str), E>,
    ) -> Result<(Vec<u8>, &'static str), E> {
        if let Some(hit) = self.get(entry, max_side) {
            return Ok(hit);
        }
        let (bytes, mime) = generate()?;
        let _ = self.put(entry, max_side, &bytes, mime);
        Ok((bytes, mime))
    }

    /// Deletes the oldest files (by modification time) until the total size is at most `max_bytes`.
    /// Returns the number of bytes freed. Files that cannot be removed are left in place.
    pub fn prune(&self) -> io::Result<u64> {
        let mut files: Vec<(std::time::SystemTime, u64, PathBuf)> = Vec::new();
        let mut total: u64 = 0;
        for dir_entry in fs::read_dir(&self.dir)? {
            let Ok(dir_entry) = dir_entry else { continue };
            let Ok(meta) = dir_entry.metadata() else {
                continue;
            };
            if !meta.is_file() || dir_entry.file_name().to_string_lossy().starts_with(".tmp-") {
                continue;
            }
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            total = total.saturating_add(meta.len());
            files.push((modified, meta.len(), dir_entry.path()));
        }

        files.sort_by(|a, b| match a.0.cmp(&b.0) {
            Ordering::Equal => a.2.cmp(&b.2),
            other => other,
        });

        let mut freed: u64 = 0;
        for (_, size, path) in files {
            if total <= self.max_bytes {
                break;
            }
            if fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(size);
                freed = freed.saturating_add(size);
            }
        }
        Ok(freed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn touch(dir: &Path, name: &str, bytes: usize) -> PathBuf {
        let path = dir.join(name);
        fs::write(&path, vec![0u8; bytes]).unwrap();
        path
    }

    fn set_mtime(path: &Path, ms: u64) {
        let file = fs::File::options().write(true).open(path).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_millis(ms))
            .unwrap();
    }

    fn entry(path: &str, size: u64, modified_ms: i64) -> FolderEntry {
        FolderEntry {
            path: path.to_string(),
            name: Path::new(path)
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned(),
            size,
            modified_ms,
            width: None,
            height: None,
        }
    }

    #[test]
    fn is_supported_is_case_insensitive() {
        assert!(is_supported(Path::new("a.JPG")));
        assert!(is_supported(Path::new("a.Tiff")));
        assert!(is_supported(Path::new("a.SVG")));
        assert!(is_supported(Path::new("a.svgz")));
        assert!(is_supported(Path::new("IMG_1.HEIC")));
        assert!(is_supported(Path::new("DSC_1.NEF")));
        assert!(is_supported(Path::new("a.jxl")));
        assert!(!is_supported(Path::new("a.psb")));
        assert!(is_supported(Path::new("a.ORA")));
        assert!(is_supported(Path::new("a.PDF")));
        assert!(is_supported(Path::new("/x/y.webp")));
        assert!(!is_supported(Path::new("a.txt")));
        assert!(!is_supported(Path::new("noext")));
    }

    #[test]
    fn scan_filters_dirs_hidden_and_unsupported() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        touch(d, "a.JPG", 1);
        touch(d, "b.png", 1);
        touch(d, "c.txt", 1);
        touch(d, "d.pdf", 1);
        touch(d, ".hidden.jpg", 1);
        fs::create_dir(d.join("sub.jpg")).unwrap();
        fs::create_dir(d.join("sub")).unwrap();
        touch(&d.join("sub"), "nested.png", 1);

        let names: Vec<String> = scan(d, SortKey::Name)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["a.JPG", "b.png", "d.pdf"]);
    }

    #[cfg(unix)]
    #[test]
    fn scan_skips_non_utf8_names_and_follows_file_symlinks() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;
        use std::os::unix::fs::symlink;

        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        let real = touch(d, "real.jpg", 3);
        let bad = d.join(OsStr::from_bytes(b"bad\xff.jpg"));
        // Some filesystems (APFS) reject non-UTF-8 names; the assertion holds either way.
        let _ = fs::write(bad, b"x");
        symlink(&real, d.join("link.png")).unwrap();
        symlink(d.join("missing.jpg"), d.join("dangling.jpg")).unwrap();

        let names: Vec<String> = scan(d, SortKey::Name)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["link.png", "real.jpg"]);
    }

    #[test]
    fn name_sort_is_natural_and_case_insensitive() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        for n in ["img10.jpg", "IMG2.jpg", "img1.jpg"] {
            touch(d, n, 1);
        }
        let names: Vec<String> = scan(d, SortKey::Name)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["img1.jpg", "IMG2.jpg", "img10.jpg"]);
    }

    #[test]
    fn modified_sort_newest_first_with_name_tie_break() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        let old = touch(d, "old.jpg", 1);
        let new = touch(d, "new.jpg", 1);
        let tie_b = touch(d, "tie_b.jpg", 1);
        let tie_a = touch(d, "tie_a.jpg", 1);
        set_mtime(&old, 1_000_000);
        set_mtime(&new, 3_000_000);
        set_mtime(&tie_a, 2_000_000);
        set_mtime(&tie_b, 2_000_000);

        let names: Vec<String> = scan(d, SortKey::Modified)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["new.jpg", "tie_a.jpg", "tie_b.jpg", "old.jpg"]);
    }

    #[test]
    fn size_sort_largest_first_with_name_tie_break() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        touch(d, "small.jpg", 10);
        touch(d, "big.jpg", 100);
        touch(d, "b_mid.jpg", 50);
        touch(d, "a_mid.jpg", 50);

        let names: Vec<String> = scan(d, SortKey::Size)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(
            names,
            vec!["big.jpg", "a_mid.jpg", "b_mid.jpg", "small.jpg"]
        );
    }

    #[test]
    fn scan_entry_fields_are_populated() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        let p = touch(d, "f.png", 7);
        set_mtime(&p, 1_234_567);
        let entries = scan(d, SortKey::Name).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].size, 7);
        assert_eq!(entries[0].modified_ms, 1_234_567);
        assert_eq!(entries[0].path, p.to_string_lossy());
    }

    #[test]
    fn siblings_finds_index_of_file() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        touch(d, "a.jpg", 1);
        let b = touch(d, "b.jpg", 1);
        touch(d, "c.jpg", 1);
        touch(d, "note.txt", 1);

        let (entries, idx) = siblings(&b, SortKey::Name).unwrap();
        assert_eq!(entries.len(), 3);
        assert_eq!(idx, Some(1));

        let (_, none) = siblings(&d.join("note.txt"), SortKey::Name).unwrap();
        assert_eq!(none, None);
    }

    #[test]
    fn key_is_stable_and_sensitive_to_inputs() {
        let e = entry("/photos/a.jpg", 100, 500);
        let k = ThumbCache::key(&e, 256);
        assert_eq!(k, ThumbCache::key(&e, 256));
        assert_ne!(k, ThumbCache::key(&entry("/photos/a.jpg", 101, 500), 256));
        assert_ne!(k, ThumbCache::key(&entry("/photos/a.jpg", 100, 501), 256));
        assert_ne!(k, ThumbCache::key(&e, 512));
    }

    #[test]
    fn key_matches_fixed_digest() {
        let e = entry("/photos/a.jpg", 100, 500);
        assert_eq!(
            ThumbCache::key(&e, 256),
            "f7aba94d8894ad239f04fdef3cb0d4bd4c033c2cff0006374779263f10d8f243"
        );
    }

    #[test]
    fn put_get_round_trip_with_mime() {
        let dir = tempfile::tempdir().unwrap();
        let cache = ThumbCache::open(dir.path().join("thumbs"), 1 << 20).unwrap();
        let e = entry("/photos/a.jpg", 1, 1);
        assert!(cache.get(&e, 256).is_none());

        cache.put(&e, 256, b"jpegbytes", "image/jpeg").unwrap();
        assert_eq!(
            cache.get(&e, 256),
            Some((b"jpegbytes".to_vec(), "image/jpeg"))
        );

        let p = entry("/photos/b.png", 1, 1);
        cache.put(&p, 256, b"pngbytes", "image/png").unwrap();
        assert_eq!(
            cache.get(&p, 256),
            Some((b"pngbytes".to_vec(), "image/png"))
        );

        assert!(cache.put(&e, 256, b"x", "image/gif").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn open_sets_private_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("thumbs");
        ThumbCache::open(&target, 1024).unwrap();
        let mode = fs::metadata(&target).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o700);
    }

    #[test]
    fn get_or_create_generates_once() {
        let dir = tempfile::tempdir().unwrap();
        let cache = ThumbCache::open(dir.path().join("thumbs"), 1 << 20).unwrap();
        let e = entry("/photos/a.jpg", 1, 1);
        let mut calls = 0;
        for _ in 0..3 {
            let out: Result<_, ()> = cache.get_or_create(&e, 256, || {
                calls += 1;
                Ok((b"thumb".to_vec(), "image/jpeg"))
            });
            assert_eq!(out.unwrap(), (b"thumb".to_vec(), "image/jpeg"));
        }
        assert_eq!(calls, 1);
    }

    #[test]
    fn get_or_create_propagates_generator_error_without_caching() {
        let dir = tempfile::tempdir().unwrap();
        let cache = ThumbCache::open(dir.path().join("thumbs"), 1 << 20).unwrap();
        let e = entry("/photos/a.jpg", 1, 1);
        let out: Result<(Vec<u8>, &'static str), &str> =
            cache.get_or_create(&e, 256, || Err("decode failed"));
        assert_eq!(out.unwrap_err(), "decode failed");
        assert!(cache.get(&e, 256).is_none());
    }

    #[test]
    fn prune_respects_max_bytes_and_removes_oldest() {
        let dir = tempfile::tempdir().unwrap();
        let cache_dir = dir.path().join("thumbs");
        let cache = ThumbCache::open(&cache_dir, 150).unwrap();
        let oldest = touch(&cache_dir, "oldest.jpg", 100);
        let middle = touch(&cache_dir, "middle.jpg", 100);
        let newest = touch(&cache_dir, "newest.png", 100);
        set_mtime(&oldest, 1_000);
        set_mtime(&middle, 2_000);
        set_mtime(&newest, 3_000);

        let freed = cache.prune().unwrap();
        assert_eq!(freed, 200);
        assert!(!oldest.exists());
        assert!(!middle.exists());
        assert!(newest.exists());
    }

    #[test]
    fn prune_leaves_temp_files_alone() {
        let dir = tempfile::tempdir().unwrap();
        let cache_dir = dir.path().join("thumbs");
        let cache = ThumbCache::open(&cache_dir, 10).unwrap();
        let tmp = touch(&cache_dir, ".tmp-abc-1-0", 100);
        let old = touch(&cache_dir, "old.jpg", 100);
        set_mtime(&tmp, 1);
        set_mtime(&old, 2);
        cache.prune().unwrap();
        assert!(tmp.exists());
        assert!(!old.exists());
    }

    #[test]
    fn recently_read_entry_survives_prune() {
        let dir = tempfile::tempdir().unwrap();
        let cache_dir = dir.path().join("thumbs");
        let cache = ThumbCache::open(&cache_dir, 150).unwrap();
        let e1 = entry("/p/a.jpg", 1, 1);
        let e2 = entry("/p/b.jpg", 2, 2);
        cache.put(&e1, 256, &[1u8; 100], "image/jpeg").unwrap();
        cache.put(&e2, 256, &[2u8; 100], "image/jpeg").unwrap();
        let p1 = cache_dir.join(format!("{}.jpg", ThumbCache::key(&e1, 256)));
        let p2 = cache_dir.join(format!("{}.jpg", ThumbCache::key(&e2, 256)));
        set_mtime(&p1, 1_000);
        set_mtime(&p2, 2_000);
        assert!(cache.get(&e1, 256).is_some());
        cache.prune().unwrap();
        assert!(p1.exists());
        assert!(!p2.exists());
    }

    #[test]
    fn prune_is_noop_under_limit() {
        let dir = tempfile::tempdir().unwrap();
        let cache = ThumbCache::open(dir.path().join("thumbs"), 1000).unwrap();
        touch(&dir.path().join("thumbs"), "a.jpg", 100);
        assert_eq!(cache.prune().unwrap(), 0);
    }

    fn write_png(dir: &Path, name: &str, w: u32, h: u32) {
        image::RgbaImage::new(w, h).save(dir.join(name)).unwrap();
    }

    fn write_ora(dir: &Path, name: &str, w: u32, h: u32) {
        let doc = sc_ora::Document {
            width: w,
            height: h,
            layers: vec![sc_ora::Layer {
                name: "Background".into(),
                x: 0,
                y: 0,
                opacity: 1.0,
                visible: true,
                blend: sc_ora::Blend::Normal,
                foreign_op: None,
                image: image::RgbaImage::new(w, h),
            }],
        };
        sc_ora::write(&doc, &dir.join(name)).unwrap();
    }

    #[test]
    fn dimensions_sort_orders_by_pixel_count_with_unknown_last() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        write_png(d, "big.png", 40, 30);
        write_png(d, "b_small.png", 10, 10);
        write_png(d, "a_small.png", 20, 5);
        write_ora(d, "mid.ora", 30, 10);
        fs::write(
            d.join("vec.svg"),
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="5" height="4"/>"#,
        )
        .unwrap();
        touch(d, "broken.png", 10);
        touch(d, "a_broken.jpg", 10);

        let entries = scan(d, SortKey::Dimensions).unwrap();
        let got: Vec<(&str, Option<u32>, Option<u32>)> = entries
            .iter()
            .map(|e| (e.name.as_str(), e.width, e.height))
            .collect();
        assert_eq!(
            got,
            vec![
                ("vec.svg", Some(5), Some(4)),
                // 100 px each: ties by name.
                ("a_small.png", Some(20), Some(5)),
                ("b_small.png", Some(10), Some(10)),
                ("mid.ora", Some(30), Some(10)),
                ("big.png", Some(40), Some(30)),
                ("a_broken.jpg", None, None),
                ("broken.png", None, None),
            ]
        );
    }

    #[test]
    fn dimensions_are_only_read_for_the_dimensions_sort() {
        let dir = tempfile::tempdir().unwrap();
        write_png(dir.path(), "a.png", 3, 2);
        for sort in [SortKey::Name, SortKey::Modified, SortKey::Size] {
            let e = scan(dir.path(), sort).unwrap();
            assert_eq!((e[0].width, e[0].height), (None, None));
        }
        let e = entries_for_paths(&[dir.path().join("a.png")], Some(SortKey::Dimensions));
        assert_eq!((e[0].width, e[0].height), (Some(3), Some(2)));
    }

    #[test]
    fn svgz_size_is_read() {
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        enc.write_all(br#"<svg xmlns="http://www.w3.org/2000/svg" width="12" height="7"/>"#)
            .unwrap();
        let p = dir.path().join("a.svgz");
        fs::write(&p, enc.finish().unwrap()).unwrap();
        assert_eq!(read_dimensions(&p), Some((12, 7)));
    }

    #[test]
    fn sizes_of_the_new_formats_are_read() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.jxl");
        fs::write(
            &p,
            include_bytes!("../../sc-engine/tests/fixtures/rgba.jxl"),
        )
        .unwrap();
        assert_eq!(read_dimensions(&p), Some((6, 4)));
        let p = dir.path().join("a.psd");
        let mut psd = b"8BPS\0\x01\0\0\0\0\0\0\0\x03".to_vec();
        psd.extend_from_slice(&[0, 0, 0, 7, 0, 0, 0, 9, 0, 8, 0, 3]);
        fs::write(&p, &psd).unwrap();
        assert_eq!(read_dimensions(&p), Some((9, 7)));
        let p = dir.path().join("a.xcf");
        fs::write(
            &p,
            include_bytes!("../../sc-engine/tests/fixtures/xcf/rgb8.xcf"),
        )
        .unwrap();
        assert_eq!(read_dimensions(&p), Some((150, 90)));
        let p = dir.path().join("a.qoi");
        image::RgbaImage::new(5, 2).save(&p).unwrap();
        assert_eq!(read_dimensions(&p), Some((5, 2)));
        let p = dir.path().join("not.heic");
        fs::write(&p, b"nothing").unwrap();
        assert_eq!(read_dimensions(&p), None);
    }

    #[test]
    fn svg_size_comes_from_root_attributes_only() {
        let dir = tempfile::tempdir().unwrap();
        let size = |body: &str| {
            let p = dir.path().join("t.svg");
            fs::write(&p, body).unwrap();
            read_dimensions(&p)
        };
        let ns = "xmlns=\"http://www.w3.org/2000/svg\"";
        assert_eq!(
            size(&format!(
                "<?xml version=\"1.0\"?><!-- c --><svg {ns} width=\"2in\" height=\"30.5px\"/>"
            )),
            Some((192, 31))
        );
        assert_eq!(
            size(&format!("<svg {ns} viewBox=\"0 0 40 20\"/>")),
            Some((40, 20))
        );
        assert_eq!(
            size(&format!("<svg {ns} width=\"80\" viewBox=\"0 0 40 20\"/>")),
            Some((80, 40))
        );
        assert_eq!(
            size(&format!("<svg {ns} width=\"100%\" height=\"50%\"/>")),
            None
        );
        assert_eq!(
            size(&format!("<svg {ns} width=\"2em\" height=\"2em\"/>")),
            None
        );
        assert_eq!(size(&format!("<svg {ns}/>")), None);
        assert_eq!(size("<html/>"), None);
        // External references are never followed: the size is read without rendering.
        assert_eq!(
            size(&format!(
                "<svg {ns} width=\"7\" height=\"5\"><image href=\"/dev/zero\"/></svg>"
            )),
            Some((7, 5))
        );
    }

    #[test]
    fn svgz_reads_are_bounded() {
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let gz = |data: &[u8]| {
            let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
            enc.write_all(data).unwrap();
            enc.finish().unwrap()
        };
        // 64 MiB of zeros compresses to a few tens of KB and holds no root element.
        let bomb = gz(&vec![0u8; 64 << 20]);
        assert!(bomb.len() < 1 << 20);
        let p = dir.path().join("bomb.svgz");
        fs::write(&p, &bomb).unwrap();
        assert_eq!(read_dimensions(&p), None);
        // Nested gzip is not unwrapped a second time.
        let nested = gz(&gz(
            br#"<svg xmlns="http://www.w3.org/2000/svg" width="3" height="3"/>"#,
        ));
        let p = dir.path().join("nested.svgz");
        fs::write(&p, nested).unwrap();
        assert_eq!(read_dimensions(&p), None);
        // The root element sits in the prefix even when the rest is huge.
        let mut big = br#"<svg xmlns="http://www.w3.org/2000/svg" width="9" height="8">"#.to_vec();
        big.extend(vec![b' '; 8 << 20]);
        let p = dir.path().join("big.svgz");
        fs::write(&p, gz(&big)).unwrap();
        assert_eq!(read_dimensions(&p), Some((9, 8)));
    }

    #[test]
    fn dimensions_json_shape() {
        let key: SortKey = serde_json::from_str("\"dimensions\"").unwrap();
        assert_eq!(key, SortKey::Dimensions);
        let v = serde_json::to_value(entry("/x/a.png", 1, 2)).unwrap();
        assert!(v["width"].is_null() && v["height"].is_null());
        let mut e = entry("/x/a.png", 1, 2);
        e.width = Some(3);
        e.height = Some(4);
        let v = serde_json::to_value(e).unwrap();
        assert_eq!(
            (v["width"].as_u64(), v["height"].as_u64()),
            (Some(3), Some(4))
        );
    }
}
