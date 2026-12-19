//! Application metadata in SQLite (PRD §10) and crash-recovery snapshots (PRD §9.6).
//!
//! Contract: `docs/p0-completion.md`, section "sc-db". Independent of Tauri and of the image engine:
//! recovery images are handed in as RGBA pixels by the caller.

mod db;
mod proc;
mod recovery;

pub use db::{Db, Favorite, MAX_RECENTS, RecentEntry, RecentRow, RecoveryRow, SharedLink};
pub use proc::process_alive;
pub use recovery::{
    MANIFEST_VERSION, Manifest, ManifestItem, RecoveryStore, StoredImage, image_file_name, now_ms,
};

/// A forked child briefly shares open file descriptors (and their flocks) with this process: tests that spawn
/// processes and tests that check owner locks must not overlap.
#[cfg(test)]
pub(crate) static SPAWN_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Database and recovery errors.
#[derive(Debug, thiserror::Error)]
pub enum DbError {
    /// SQLite error.
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// Filesystem error.
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    /// Corrupt or unexpected data.
    #[error("invalid data: {0}")]
    Invalid(String),
}
