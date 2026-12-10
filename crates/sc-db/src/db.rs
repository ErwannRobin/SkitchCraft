//! SQLite metadata: recents, favorites, preferences and recovery-session rows (PRD §10).

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;

use crate::DbError;
use crate::recovery::now_ms;

/// Recents keep the newest rows only.
pub const MAX_RECENTS: usize = 50;

const SCHEMA_VERSION: i64 = 1;

const SCHEMA_V1: &str = "
CREATE TABLE recent_files (id INTEGER PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, last_opened_at INTEGER NOT NULL,
  file_type TEXT, width INTEGER, height INTEGER);
CREATE TABLE favorites (id INTEGER PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE thumbnails (id INTEGER PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, cache_path TEXT NOT NULL,
  file_modified_at INTEGER, file_size INTEGER, width INTEGER, height INTEGER);
CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE recovery_sessions (id TEXT PRIMARY KEY, source_path TEXT, recovery_path TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
";

/// Security-scoped bookmarks of recent files and folders (Mac App Store sandbox, docs/app-store.md). Added to schema
/// v1 with `IF NOT EXISTS` and no version change: an older app still opens the database and ignores the table.
const BOOKMARKS_TABLE: &str = "
CREATE TABLE IF NOT EXISTS bookmarks (file_path TEXT PRIMARY KEY, data BLOB NOT NULL);
";

/// A file to record in the recents list.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RecentEntry {
    /// Absolute path.
    pub path: String,
    /// Format name, e.g. `png`.
    pub file_type: Option<String>,
    /// Pixel width.
    pub width: Option<u32>,
    /// Pixel height.
    pub height: Option<u32>,
}

/// A stored recent file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecentRow {
    /// Absolute path.
    pub path: String,
    /// Unix milliseconds of the last open.
    pub last_opened_ms: u64,
    /// Format name.
    pub file_type: Option<String>,
    /// Pixel width.
    pub width: Option<u32>,
    /// Pixel height.
    pub height: Option<u32>,
}

/// A favorite file (P2, unused for now).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Favorite {
    /// Absolute path.
    pub path: String,
    /// Unix milliseconds.
    pub created_ms: u64,
}

/// A row of `recovery_sessions`; the snapshot itself lives in `recovery_path`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecoveryRow {
    /// Session id.
    pub id: String,
    /// Source path of the first item.
    pub source_path: Option<String>,
    /// Snapshot directory.
    pub recovery_path: String,
    /// Unix milliseconds.
    pub created_ms: u64,
    /// Unix milliseconds.
    pub updated_ms: u64,
}

/// Handle to the application database (`workspace.db` in the app data directory).
pub struct Db {
    conn: Mutex<Connection>,
}

fn to_i64(v: u64) -> i64 {
    i64::try_from(v).unwrap_or(i64::MAX)
}

fn to_u64(v: i64) -> u64 {
    u64::try_from(v).unwrap_or(0)
}

impl Db {
    /// Opens (creating and migrating) the database at `path`.
    pub fn open(path: &Path) -> Result<Self, DbError> {
        let conn = Connection::open(path)?;
        // WAL is a no-op for in-memory databases and best effort elsewhere.
        let _ = conn.execute_batch("PRAGMA journal_mode = WAL;");
        Self::init(conn)
    }

    /// Opens a private in-memory database (tests).
    pub fn open_in_memory() -> Result<Self, DbError> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> Result<Self, DbError> {
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        migrate(&mut conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        // A panic while holding the lock cannot leave the connection half-updated: every write is one statement
        // or a transaction.
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// The schema version (`PRAGMA user_version`).
    pub fn schema_version(&self) -> Result<i64, DbError> {
        Ok(self
            .lock()
            .query_row("PRAGMA user_version", [], |r| r.get(0))?)
    }

    // ---- recents ----

    /// Inserts or refreshes a recent file (now), keeping the newest [`MAX_RECENTS`].
    pub fn recent_add(&self, entry: &RecentEntry) -> Result<(), DbError> {
        self.recent_add_at(entry, now_ms())
    }

    /// Like [`Db::recent_add`] with an explicit time. The stored time is always newer than every existing row,
    /// so the order follows the order of calls even within one millisecond.
    pub fn recent_add_at(&self, entry: &RecentEntry, at_ms: u64) -> Result<(), DbError> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let max: i64 = tx.query_row(
            "SELECT COALESCE(MAX(last_opened_at), 0) FROM recent_files",
            [],
            |r| r.get(0),
        )?;
        let at = to_i64(at_ms).max(max.saturating_add(1));
        tx.execute(
            "INSERT INTO recent_files (file_path, last_opened_at, file_type, width, height)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(file_path) DO UPDATE SET
               last_opened_at = excluded.last_opened_at,
               file_type = COALESCE(excluded.file_type, file_type),
               width = COALESCE(excluded.width, width),
               height = COALESCE(excluded.height, height)",
            params![entry.path, at, entry.file_type, entry.width, entry.height],
        )?;
        tx.execute(
            "DELETE FROM recent_files WHERE id NOT IN
               (SELECT id FROM recent_files ORDER BY last_opened_at DESC, id DESC LIMIT ?1)",
            params![MAX_RECENTS as i64],
        )?;
        tx.execute(DROP_ORPHAN_BOOKMARKS, [])?;
        tx.commit()?;
        Ok(())
    }

    /// Newest first, at most `limit` rows.
    pub fn recent_list(&self, limit: usize) -> Result<Vec<RecentRow>, DbError> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT file_path, last_opened_at, file_type, width, height FROM recent_files
             ORDER BY last_opened_at DESC, id DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![to_i64(limit as u64)], |r| {
            Ok(RecentRow {
                path: r.get(0)?,
                last_opened_ms: to_u64(r.get(1)?),
                file_type: r.get(2)?,
                width: r.get(3)?,
                height: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Removes every recent file.
    pub fn recent_clear(&self) -> Result<(), DbError> {
        self.lock()
            .execute_batch("DELETE FROM recent_files; DELETE FROM bookmarks;")?;
        Ok(())
    }

    // ---- bookmarks ----

    /// Stores (or replaces) the security-scoped bookmark of a recent path. A path that is not a recent file is
    /// ignored: bookmarks only live as long as their recent row.
    pub fn bookmark_set(&self, path: &str, data: &[u8]) -> Result<(), DbError> {
        self.lock().execute(
            "INSERT INTO bookmarks (file_path, data)
             SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM recent_files WHERE file_path = ?1)
             ON CONFLICT(file_path) DO UPDATE SET data = excluded.data",
            params![path, data],
        )?;
        Ok(())
    }

    /// Every stored bookmark, as (path, data).
    pub fn bookmark_list(&self) -> Result<Vec<(String, Vec<u8>)>, DbError> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT file_path, data FROM bookmarks")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Forgets the bookmark of a path (no error when absent).
    pub fn bookmark_remove(&self, path: &str) -> Result<(), DbError> {
        self.lock()
            .execute("DELETE FROM bookmarks WHERE file_path = ?1", params![path])?;
        Ok(())
    }

    // ---- preferences ----

    /// A stored JSON value; `None` when unset.
    pub fn pref_get(&self, key: &str) -> Result<Option<Value>, DbError> {
        let raw: Option<String> = self
            .lock()
            .query_row(
                "SELECT value FROM preferences WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        raw.map(|s| {
            serde_json::from_str(&s)
                .map_err(|e| DbError::Invalid(format!("preference {key:?} is not valid JSON: {e}")))
        })
        .transpose()
    }

    /// Stores a JSON value, replacing any previous one.
    pub fn pref_set(&self, key: &str, value: &Value) -> Result<(), DbError> {
        let json = serde_json::to_string(value)
            .map_err(|e| DbError::Invalid(format!("preference {key:?}: {e}")))?;
        self.lock().execute(
            "INSERT INTO preferences (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, json, to_i64(now_ms())],
        )?;
        Ok(())
    }

    // ---- favorites (P2) ----

    /// Adds a favorite; adding twice keeps the first time.
    pub fn favorite_add(&self, path: &str) -> Result<(), DbError> {
        self.lock().execute(
            "INSERT OR IGNORE INTO favorites (file_path, created_at) VALUES (?1, ?2)",
            params![path, to_i64(now_ms())],
        )?;
        Ok(())
    }

    /// Removes a favorite (no error when absent).
    pub fn favorite_remove(&self, path: &str) -> Result<(), DbError> {
        self.lock()
            .execute("DELETE FROM favorites WHERE file_path = ?1", params![path])?;
        Ok(())
    }

    /// Newest first.
    pub fn favorite_list(&self) -> Result<Vec<Favorite>, DbError> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT file_path, created_at FROM favorites ORDER BY created_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Favorite {
                path: r.get(0)?,
                created_ms: to_u64(r.get(1)?),
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    // ---- recovery rows ----

    /// Inserts or updates a session row; `created_ms` of an existing row is kept.
    pub fn recovery_upsert(&self, row: &RecoveryRow) -> Result<(), DbError> {
        self.lock().execute(
            "INSERT INTO recovery_sessions (id, source_path, recovery_path, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
               source_path = excluded.source_path,
               recovery_path = excluded.recovery_path,
               updated_at = excluded.updated_at",
            params![
                row.id,
                row.source_path,
                row.recovery_path,
                to_i64(row.created_ms),
                to_i64(row.updated_ms)
            ],
        )?;
        Ok(())
    }

    /// All session rows, newest update first.
    pub fn recovery_list(&self) -> Result<Vec<RecoveryRow>, DbError> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT id, source_path, recovery_path, created_at, updated_at FROM recovery_sessions
             ORDER BY updated_at DESC, id",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(RecoveryRow {
                id: r.get(0)?,
                source_path: r.get(1)?,
                recovery_path: r.get(2)?,
                created_ms: to_u64(r.get(3)?),
                updated_ms: to_u64(r.get(4)?),
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Deletes a session row (no error when absent).
    pub fn recovery_delete(&self, id: &str) -> Result<(), DbError> {
        self.lock()
            .execute("DELETE FROM recovery_sessions WHERE id = ?1", params![id])?;
        Ok(())
    }
}

fn migrate(conn: &mut Connection) -> Result<(), DbError> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version > SCHEMA_VERSION {
        return Err(DbError::Invalid(format!(
            "database schema v{version} is newer than this app (v{SCHEMA_VERSION})"
        )));
    }
    if version < 1 {
        let tx = conn.transaction()?;
        tx.execute_batch(SCHEMA_V1)?;
        tx.pragma_update(None, "user_version", 1)?;
        tx.commit()?;
    }
    conn.execute_batch(BOOKMARKS_TABLE)?;
    Ok(())
}

const DROP_ORPHAN_BOOKMARKS: &str =
    "DELETE FROM bookmarks WHERE file_path NOT IN (SELECT file_path FROM recent_files)";

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn entry(path: &str) -> RecentEntry {
        RecentEntry {
            path: path.into(),
            ..Default::default()
        }
    }

    #[test]
    fn migrates_to_v1_and_reopens() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        {
            let db = Db::open(&path).unwrap();
            assert_eq!(db.schema_version().unwrap(), 1);
            db.pref_set("k", &json!(1)).unwrap();
        }
        let db = Db::open(&path).unwrap();
        assert_eq!(db.schema_version().unwrap(), 1);
        assert_eq!(db.pref_get("k").unwrap(), Some(json!(1)));
    }

    #[test]
    fn schema_has_all_tables() {
        let db = Db::open_in_memory().unwrap();
        let conn = db.lock();
        for t in [
            "recent_files",
            "favorites",
            "thumbnails",
            "preferences",
            "recovery_sessions",
            "bookmarks",
        ] {
            let n: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                    params![t],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(n, 1, "{t}");
        }
    }

    #[test]
    fn bookmarks_follow_their_recent_row() {
        let db = Db::open_in_memory().unwrap();
        // no recent row: ignored
        db.bookmark_set("/a.png", b"x").unwrap();
        assert!(db.bookmark_list().unwrap().is_empty());

        db.recent_add(&entry("/a.png")).unwrap();
        db.bookmark_set("/a.png", b"x").unwrap();
        db.bookmark_set("/a.png", b"y").unwrap();
        assert_eq!(
            db.bookmark_list().unwrap(),
            vec![("/a.png".to_string(), b"y".to_vec())]
        );
        db.bookmark_remove("/a.png").unwrap();
        assert!(db.bookmark_list().unwrap().is_empty());

        db.bookmark_set("/a.png", b"y").unwrap();
        db.recent_clear().unwrap();
        assert!(db.bookmark_list().unwrap().is_empty());
    }

    #[test]
    fn bookmarks_leave_with_trimmed_recents() {
        let db = Db::open_in_memory().unwrap();
        db.recent_add(&entry("/old.png")).unwrap();
        db.bookmark_set("/old.png", b"x").unwrap();
        for i in 0..MAX_RECENTS {
            db.recent_add(&entry(&format!("/{i}.png"))).unwrap();
        }
        assert!(db.bookmark_list().unwrap().is_empty());
    }

    #[test]
    fn bookmarks_table_added_to_an_existing_v1_database() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        {
            let c = Connection::open(&path).unwrap();
            c.execute_batch(SCHEMA_V1).unwrap();
            c.pragma_update(None, "user_version", 1).unwrap();
        }
        let db = Db::open(&path).unwrap();
        assert_eq!(db.schema_version().unwrap(), 1);
        db.recent_add(&entry("/a.png")).unwrap();
        db.bookmark_set("/a.png", b"x").unwrap();
        assert_eq!(db.bookmark_list().unwrap().len(), 1);
    }

    #[test]
    fn rejects_newer_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        {
            let c = Connection::open(&path).unwrap();
            c.pragma_update(None, "user_version", 99).unwrap();
        }
        assert!(matches!(Db::open(&path), Err(DbError::Invalid(_))));
    }

    #[test]
    fn recents_newest_first_and_upsert() {
        let db = Db::open_in_memory().unwrap();
        db.recent_add_at(&entry("/a"), 1000).unwrap();
        db.recent_add_at(&entry("/b"), 2000).unwrap();
        db.recent_add_at(
            &RecentEntry {
                path: "/a".into(),
                file_type: Some("png".into()),
                width: Some(10),
                height: Some(20),
            },
            3000,
        )
        .unwrap();
        let list = db.recent_list(10).unwrap();
        assert_eq!(
            list.iter().map(|r| r.path.as_str()).collect::<Vec<_>>(),
            ["/a", "/b"]
        );
        assert_eq!(list[0].last_opened_ms, 3000);
        assert_eq!(list[0].file_type.as_deref(), Some("png"));
        assert_eq!((list[0].width, list[0].height), (Some(10), Some(20)));
        // Re-adding without metadata keeps what is known.
        db.recent_add_at(&entry("/a"), 4000).unwrap();
        let list = db.recent_list(10).unwrap();
        assert_eq!(list[0].width, Some(10));
        assert_eq!(db.recent_list(1).unwrap().len(), 1);
    }

    #[test]
    fn recents_order_holds_within_one_millisecond() {
        let db = Db::open_in_memory().unwrap();
        db.recent_add_at(&entry("/a"), 5).unwrap();
        db.recent_add_at(&entry("/b"), 5).unwrap();
        db.recent_add_at(&entry("/a"), 5).unwrap();
        let paths: Vec<_> = db
            .recent_list(10)
            .unwrap()
            .into_iter()
            .map(|r| r.path)
            .collect();
        assert_eq!(paths, ["/a", "/b"]);
    }

    #[test]
    fn recents_keep_newest_fifty() {
        let db = Db::open_in_memory().unwrap();
        for i in 0..60u64 {
            db.recent_add_at(&entry(&format!("/f{i}")), 1000 + i)
                .unwrap();
        }
        let list = db.recent_list(100).unwrap();
        assert_eq!(list.len(), MAX_RECENTS);
        assert_eq!(list[0].path, "/f59");
        assert_eq!(list.last().unwrap().path, "/f10");
    }

    #[test]
    fn recents_clear() {
        let db = Db::open_in_memory().unwrap();
        db.recent_add(&entry("/a")).unwrap();
        db.recent_clear().unwrap();
        assert!(db.recent_list(10).unwrap().is_empty());
    }

    #[test]
    fn preferences_round_trip() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.pref_get("x").unwrap(), None);
        let v = json!({"screen": "CommandOrControl+Shift+1", "n": [1, 2, null], "b": true});
        db.pref_set("capture.shortcuts", &v).unwrap();
        assert_eq!(db.pref_get("capture.shortcuts").unwrap(), Some(v));
        db.pref_set("capture.shortcuts", &json!(null)).unwrap();
        assert_eq!(db.pref_get("capture.shortcuts").unwrap(), Some(json!(null)));
        db.pref_set("s", &json!("text")).unwrap();
        assert_eq!(db.pref_get("s").unwrap(), Some(json!("text")));
    }

    #[test]
    fn favorites_add_remove_list() {
        let db = Db::open_in_memory().unwrap();
        db.favorite_add("/a").unwrap();
        db.favorite_add("/a").unwrap();
        db.favorite_add("/b").unwrap();
        assert_eq!(db.favorite_list().unwrap().len(), 2);
        db.favorite_remove("/a").unwrap();
        db.favorite_remove("/missing").unwrap();
        let list = db.favorite_list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].path, "/b");
    }

    #[test]
    fn recovery_rows_upsert_list_delete() {
        let db = Db::open_in_memory().unwrap();
        let mut row = RecoveryRow {
            id: "1-main-5".into(),
            source_path: Some("/x.png".into()),
            recovery_path: "/r/1-main-5".into(),
            created_ms: 10,
            updated_ms: 10,
        };
        db.recovery_upsert(&row).unwrap();
        row.created_ms = 99;
        row.updated_ms = 20;
        row.source_path = None;
        db.recovery_upsert(&row).unwrap();
        let list = db.recovery_list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].created_ms, 10);
        assert_eq!(list[0].updated_ms, 20);
        assert_eq!(list[0].source_path, None);
        db.recovery_delete("1-main-5").unwrap();
        db.recovery_delete("1-main-5").unwrap();
        assert!(db.recovery_list().unwrap().is_empty());
    }

    #[test]
    fn usable_from_several_threads() {
        let db = std::sync::Arc::new(Db::open_in_memory().unwrap());
        let handles: Vec<_> = (0..4)
            .map(|t| {
                let db = db.clone();
                std::thread::spawn(move || {
                    for i in 0..10 {
                        db.recent_add(&entry(&format!("/t{t}-{i}"))).unwrap();
                        db.pref_set(&format!("k{t}"), &json!(i)).unwrap();
                    }
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }
        assert_eq!(db.recent_list(100).unwrap().len(), 40);
    }
}
