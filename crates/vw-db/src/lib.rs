//! Application metadata in SQLite (PRD §10) and crash-recovery snapshots (PRD §9.6).
//!
//! Contract: `docs/p0-completion.md`, section "vw-db". Independent of Tauri and of the image engine:
//! recovery images are handed in as RGBA pixels by the caller.

use std::path::Path;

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

/// Handle to the application database (`workspace.db` in the app data directory).
pub struct Db {
    _conn: std::sync::Mutex<rusqlite::Connection>,
}

impl Db {
    /// Opens (creating and migrating) the database at `path`.
    pub fn open(path: &Path) -> Result<Self, DbError> {
        let conn = rusqlite::Connection::open(path)?;
        Ok(Self {
            _conn: std::sync::Mutex::new(conn),
        })
    }
}
