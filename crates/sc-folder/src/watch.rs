//! Non-recursive file-system watcher with a per-path debounce, built on `notify`.
//!
//! Files are watched through their parent folder, so atomic saves (write a temp file, rename it
//! over the target) keep reporting. Events inside a watched folder are reported with the folder's
//! path.

use std::collections::{BTreeSet, HashMap};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use notify::event::{MetadataKind, ModifyKind, RenameMode};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher as _};
use serde::Serialize;

/// Quiet time per path before a change is reported.
pub const DEBOUNCE: Duration = Duration::from_millis(300);

/// What happened to a watched path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    Modified,
    Removed,
    Created,
}

/// A debounced change. `path` is the watched path exactly as it was given to [`Watcher::new`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub path: String,
    pub kind: ChangeKind,
}

/// Merges a pending kind with a newer one for the same path.
fn merge(old: ChangeKind, new: ChangeKind) -> ChangeKind {
    use ChangeKind::*;
    match (old, new) {
        (Created, Modified) => Created,
        (Removed, Created) => Modified,
        (_, n) => n,
    }
}

/// Per-key trailing debounce: a key is due `delay` after its last event.
struct Debouncer<K> {
    delay: Duration,
    pending: HashMap<K, (Instant, ChangeKind)>,
}

impl<K: std::hash::Hash + Eq + Clone> Debouncer<K> {
    fn new(delay: Duration) -> Self {
        Self {
            delay,
            pending: HashMap::new(),
        }
    }

    fn push(&mut self, key: K, kind: ChangeKind, now: Instant) {
        let due = now + self.delay;
        self.pending
            .entry(key)
            .and_modify(|(d, k)| {
                *d = due;
                *k = merge(*k, kind);
            })
            .or_insert((due, kind));
    }

    fn next_deadline(&self) -> Option<Instant> {
        self.pending.values().map(|(d, _)| *d).min()
    }

    fn drain_due(&mut self, now: Instant) -> Vec<(K, ChangeKind)> {
        let due: Vec<K> = self
            .pending
            .iter()
            .filter(|(_, (d, _))| *d <= now)
            .map(|(k, _)| k.clone())
            .collect();
        due.into_iter()
            .filter_map(|k| self.pending.remove(&k).map(|(_, kind)| (k, kind)))
            .collect()
    }
}

struct Route {
    /// The path as the caller gave it; reported in changes.
    original: String,
    /// Canonical path (or canonical parent + file name when it does not exist yet).
    canon: PathBuf,
    is_dir: bool,
}

impl Route {
    /// True when an event at `ev` belongs to this watched path.
    fn matches(&self, ev: &Path) -> bool {
        if ev == self.canon {
            return true;
        }
        if !self.is_dir || ev.parent() != Some(self.canon.as_path()) {
            return false;
        }
        let hidden = ev
            .file_name()
            .and_then(|n| n.to_str())
            .is_none_or(|n| n.starts_with('.'));
        !hidden && crate::is_supported(ev)
    }
}

/// Canonical form of `path`; a missing file resolves through its parent folder.
fn canonical(path: &Path) -> Option<PathBuf> {
    if let Ok(p) = dunce::canonicalize(path) {
        return Some(p);
    }
    let name = path.file_name()?;
    let parent = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    dunce::canonicalize(parent).ok().map(|p| p.join(name))
}

/// Maps a notify event to `(path, kind)` pairs.
fn classify(ev: &Event) -> Vec<(PathBuf, ChangeKind)> {
    use ChangeKind::*;
    let paths = &ev.paths;
    match ev.kind {
        EventKind::Create(_) => paths.iter().map(|p| (p.clone(), Created)).collect(),
        EventKind::Remove(_) => paths.iter().map(|p| (p.clone(), Removed)).collect(),
        EventKind::Modify(ModifyKind::Name(mode)) => match mode {
            RenameMode::From => paths.iter().map(|p| (p.clone(), Removed)).collect(),
            RenameMode::To => paths.iter().map(|p| (p.clone(), Created)).collect(),
            RenameMode::Both if paths.len() == 2 => {
                vec![(paths[0].clone(), Removed), (paths[1].clone(), Created)]
            }
            // Direction unknown (FSEvents): decide by what is on disk now.
            _ => paths
                .iter()
                .map(|p| (p.clone(), if p.exists() { Created } else { Removed }))
                .collect(),
        },
        EventKind::Modify(ModifyKind::Metadata(
            MetadataKind::AccessTime | MetadataKind::Permissions | MetadataKind::Ownership,
        )) => Vec::new(),
        EventKind::Modify(_) => paths.iter().map(|p| (p.clone(), Modified)).collect(),
        _ => Vec::new(),
    }
}

/// Watches files and folders (non-recursive) and reports debounced changes to a callback.
///
/// Dropping the watcher stops it. Folder events carry the folder's path and only concern
/// supported image files directly inside it. For a watched file, what is on disk when the
/// debounce fires decides: present is `Modified` (including remove + create saves), missing is
/// `Removed`.
pub struct Watcher {
    _inner: RecommendedWatcher,
}

impl Watcher {
    /// Starts watching `paths`. Paths that cannot be watched (missing parent, no permission) are
    /// skipped. `on_change` runs on a background thread.
    pub fn new(paths: &[PathBuf], on_change: impl Fn(Change) + Send + 'static) -> io::Result<Self> {
        let mut routes = Vec::new();
        let mut dirs = BTreeSet::new();
        for p in paths {
            let Some(original) = p.to_str() else { continue };
            let Some(canon) = canonical(p) else { continue };
            let is_dir = canon.is_dir();
            let dir = if is_dir {
                Some(canon.clone())
            } else {
                canon.parent().map(Path::to_path_buf)
            };
            let Some(dir) = dir else { continue };
            dirs.insert(dir);
            routes.push(Route {
                original: original.to_owned(),
                canon,
                is_dir,
            });
        }

        let (tx, rx) = mpsc::channel::<(String, ChangeKind)>();
        let targets: HashMap<String, (PathBuf, bool)> = routes
            .iter()
            .map(|r| (r.original.clone(), (r.canon.clone(), r.is_dir)))
            .collect();
        let handler = move |res: notify::Result<Event>| {
            let Ok(ev) = res else { return };
            for (path, kind) in classify(&ev) {
                for route in routes.iter().filter(|r| r.matches(&path)) {
                    let _ = tx.send((route.original.clone(), kind));
                }
            }
        };
        let mut inner = notify::recommended_watcher(handler).map_err(to_io)?;
        for dir in &dirs {
            // Skip folders that vanished or are unreadable; the rest still work.
            let _ = inner.watch(dir, RecursiveMode::NonRecursive);
        }

        std::thread::Builder::new()
            .name("sc-folder-watch".into())
            .spawn(move || debounce_loop(rx, targets, on_change))?;
        Ok(Self { _inner: inner })
    }
}

fn debounce_loop(
    rx: mpsc::Receiver<(String, ChangeKind)>,
    targets: HashMap<String, (PathBuf, bool)>,
    on_change: impl Fn(Change),
) {
    let mut deb = Debouncer::new(DEBOUNCE);
    loop {
        let msg = match deb.next_deadline() {
            Some(d) => rx.recv_timeout(d.saturating_duration_since(Instant::now())),
            None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match msg {
            Ok((key, kind)) => deb.push(key, kind, Instant::now()),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
        for (path, kind) in deb.drain_due(Instant::now()) {
            let kind = match targets.get(&path) {
                Some((canon, false)) => {
                    if canon.exists() {
                        ChangeKind::Modified
                    } else {
                        ChangeKind::Removed
                    }
                }
                _ => kind,
            };
            on_change(Change { path, kind });
        }
    }
}

fn to_io(e: notify::Error) -> io::Error {
    io::Error::other(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::Receiver;

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    #[test]
    fn merge_rules() {
        use ChangeKind::*;
        assert_eq!(merge(Created, Modified), Created);
        assert_eq!(merge(Removed, Created), Modified);
        assert_eq!(merge(Modified, Removed), Removed);
        assert_eq!(merge(Modified, Modified), Modified);
    }

    #[test]
    fn debouncer_is_trailing_and_per_key() {
        let t0 = Instant::now();
        let mut d = Debouncer::new(ms(300));
        d.push("a", ChangeKind::Modified, t0);
        d.push("b", ChangeKind::Removed, t0 + ms(100));
        d.push("a", ChangeKind::Modified, t0 + ms(200)); // resets a to t0+500
        assert_eq!(d.next_deadline(), Some(t0 + ms(400)));
        assert!(d.drain_due(t0 + ms(399)).is_empty());
        assert_eq!(d.drain_due(t0 + ms(400)), vec![("b", ChangeKind::Removed)]);
        assert!(d.drain_due(t0 + ms(499)).is_empty());
        assert_eq!(d.drain_due(t0 + ms(500)), vec![("a", ChangeKind::Modified)]);
        assert_eq!(d.next_deadline(), None);
    }

    #[test]
    fn route_matching() {
        let folder = Route {
            original: "/d".into(),
            canon: "/d".into(),
            is_dir: true,
        };
        assert!(folder.matches(Path::new("/d")));
        assert!(folder.matches(Path::new("/d/a.png")));
        assert!(!folder.matches(Path::new("/d/a.txt")));
        assert!(!folder.matches(Path::new("/d/.a.png")));
        assert!(!folder.matches(Path::new("/d/sub/a.png")));
        let file = Route {
            original: "/d/x.txt".into(),
            canon: "/d/x.txt".into(),
            is_dir: false,
        };
        assert!(file.matches(Path::new("/d/x.txt")));
        assert!(!file.matches(Path::new("/d/y.txt")));
    }

    fn collect(rx: &Receiver<Change>, wait: Duration) -> Vec<Change> {
        let end = Instant::now() + wait;
        let mut out = Vec::new();
        while let Some(left) = end.checked_duration_since(Instant::now()) {
            if let Ok(c) = rx.recv_timeout(left) {
                out.push(c);
            }
        }
        out
    }

    fn start(paths: &[PathBuf]) -> (Watcher, Receiver<Change>) {
        let (tx, rx) = mpsc::channel();
        let w = Watcher::new(paths, move |c| {
            let _ = tx.send(c);
        })
        .unwrap();
        std::thread::sleep(ms(200)); // let the backend start
        (w, rx)
    }

    #[test]
    fn reports_file_modification_once_for_a_burst() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.png");
        fs::write(&file, b"1").unwrap();
        let (_w, rx) = start(std::slice::from_ref(&file));
        for i in 0..5u8 {
            fs::write(&file, [i; 4]).unwrap();
            std::thread::sleep(ms(20));
        }
        let got = collect(&rx, ms(1500));
        assert!(!got.is_empty(), "no event");
        assert!(got.len() <= 2, "not debounced: {got:?}");
        let want = file.to_str().unwrap();
        assert!(
            got.iter()
                .all(|c| c.path == want && c.kind == ChangeKind::Modified)
        );
    }

    #[test]
    fn reports_file_removal() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.png");
        fs::write(&file, b"1").unwrap();
        let (_w, rx) = start(std::slice::from_ref(&file));
        fs::remove_file(&file).unwrap();
        let got = collect(&rx, ms(1500));
        assert_eq!(got.last().map(|c| c.kind), Some(ChangeKind::Removed));
    }

    #[test]
    fn reports_created_file_in_watched_folder_with_folder_path() {
        let dir = tempfile::tempdir().unwrap();
        let (_w, rx) = start(&[dir.path().to_path_buf()]);
        fs::write(dir.path().join("new.png"), b"1").unwrap();
        fs::write(dir.path().join("ignored.txt"), b"1").unwrap();
        let got = collect(&rx, ms(1500));
        assert!(!got.is_empty(), "no event");
        let want = dir.path().to_str().unwrap();
        assert!(got.iter().all(|c| c.path == want));
        assert_eq!(got[0].kind, ChangeKind::Created);
    }

    #[test]
    fn file_and_its_folder_both_hear_a_change() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.png");
        fs::write(&file, b"1").unwrap();
        let (_w, rx) = start(&[file.clone(), dir.path().to_path_buf()]);
        fs::write(&file, b"22").unwrap();
        let got = collect(&rx, ms(1500));
        assert!(
            got.iter().any(|c| c.path == file.to_str().unwrap()),
            "{got:?}"
        );
        assert!(
            got.iter().any(|c| c.path == dir.path().to_str().unwrap()),
            "{got:?}"
        );
    }

    #[test]
    fn missing_paths_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let w = Watcher::new(&[dir.path().join("no/such/file.png")], |_| {});
        assert!(w.is_ok());
    }

    #[test]
    fn entries_for_paths_keeps_order_and_drops_bad() {
        let dir = tempfile::tempdir().unwrap();
        let b = dir.path().join("b.png");
        let a = dir.path().join("a.svg");
        let t = dir.path().join("t.txt");
        for p in [&a, &b, &t] {
            fs::write(p, b"x").unwrap();
        }
        let missing = dir.path().join("m.png");
        let given = [
            b.clone(),
            missing,
            t,
            a.clone(),
            dir.path().to_path_buf(),
            b.clone(),
        ];
        let got = crate::entries_for_paths(&given, None);
        let names: Vec<_> = got.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["b.png", "a.svg"]);
        let sorted = crate::entries_for_paths(&given, Some(crate::SortKey::Name));
        let names: Vec<_> = sorted.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["a.svg", "b.png"]);
        assert!(crate::entries_for_paths::<PathBuf>(&[], None).is_empty());
    }
}
