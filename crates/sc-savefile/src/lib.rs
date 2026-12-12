//! Writes a file through a temporary one, so it is never left half-written.
//!
//! The temporary file goes next to the destination, so the last step is a rename. In the macOS App Sandbox the app
//! may write only the file the user picked in the Save panel, not a new file beside it: there [`temp_path`] picks the
//! system temporary folder instead, and [`replace`] copies the finished file over the destination when it cannot be
//! renamed there.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// Where to write the temporary file `name` before it becomes `dst`: next to `dst` when its folder takes new files,
/// else (the folder may not be written, as in the App Sandbox) in the system temporary folder, under a unique name.
/// Nothing is left at the returned path.
pub fn temp_path(dst: &Path, name: &str) -> PathBuf {
    let beside = dst.with_file_name(name);
    match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&beside)
    {
        Ok(f) => {
            drop(f);
            let _ = fs::remove_file(&beside);
            beside
        }
        Err(e) if e.kind() == ErrorKind::PermissionDenied => {
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            std::env::temp_dir().join(format!("{}-{n}-{name}", std::process::id()))
        }
        // already there (the caller replaces it) or another failure the real write reports
        Err(_) => beside,
    }
}

/// Moves the finished temporary file `tmp` to `dst`, replacing it. When it cannot be renamed there (another volume,
/// or the sandbox lets the app write only `dst` itself) it is copied over `dst`, then removed. `tmp` is removed
/// whatever happens.
pub fn replace(tmp: &Path, dst: &Path) -> io::Result<()> {
    if fs::rename(tmp, dst).is_ok() {
        return Ok(());
    }
    let copied = fs::copy(tmp, dst).map(|_| ());
    let _ = fs::remove_file(tmp);
    copied
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn temp_beside_a_writable_folder() {
        let dir = tempfile::tempdir().unwrap();
        let dst = dir.path().join("out.png");
        let tmp = temp_path(&dst, ".out.png.tmp");
        assert_eq!(tmp, dir.path().join(".out.png.tmp"));
        assert!(!tmp.exists(), "the probe file is removed");
    }

    #[test]
    fn replace_moves_the_file_over_the_destination() {
        let dir = tempfile::tempdir().unwrap();
        let dst = dir.path().join("out.txt");
        fs::write(&dst, "old").unwrap();
        let tmp = temp_path(&dst, "out.txt.tmp");
        fs::write(&tmp, "new").unwrap();
        replace(&tmp, &dst).unwrap();
        assert_eq!(fs::read_to_string(&dst).unwrap(), "new");
        assert!(!tmp.exists());
    }

    #[test]
    fn replace_copies_when_it_cannot_rename() {
        // a temporary file in another folder still lands on the destination (rename may fail across volumes)
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let tmp = a.path().join("t");
        let dst = b.path().join("out.txt");
        fs::write(&tmp, "data").unwrap();
        replace(&tmp, &dst).unwrap();
        assert_eq!(fs::read_to_string(&dst).unwrap(), "data");
        assert!(!tmp.exists());
    }

    #[cfg(unix)]
    #[test]
    fn temp_elsewhere_when_the_folder_is_read_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let ro = dir.path().join("ro");
        fs::create_dir(&ro).unwrap();
        fs::set_permissions(&ro, fs::Permissions::from_mode(0o555)).unwrap();
        // root ignores folder permissions: nothing to check then
        let writable = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(ro.join("probe"))
            .is_ok();
        if !writable {
            let tmp = temp_path(&ro.join("out.png"), ".out.png.tmp");
            assert!(tmp.starts_with(std::env::temp_dir()));
            assert!(tmp.to_string_lossy().ends_with(".out.png.tmp"));
        }
        fs::set_permissions(&ro, fs::Permissions::from_mode(0o755)).unwrap();
    }
}
