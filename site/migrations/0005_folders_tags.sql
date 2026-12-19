-- SkitchCraft Cloud (issue #287, 5.3 R): folders and tags of an owner's pictures, private to the owner (never on a
-- public address, never on a share page). Additive only (S8): the previous Worker never reads these tables or the new
-- column and keeps working.

-- Folders hold pictures and folders. `id` is opaque and stable (`f_…`). `parent_id` null: at the root. A parent that
-- no longer exists reads as the root (a move into a deleted folder lands in the root).
CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  name TEXT NOT NULL,
  parent_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX folders_owner ON folders(owner_id, parent_id);

-- Tags: known by their name. `name` is as first given (or renamed); `name_key` is how names compare: Unicode NFC, then
-- lower case. `color` is `#rrggbb`.
CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (owner_id, name_key)
);

CREATE TABLE publication_tags (
  publication_id TEXT NOT NULL REFERENCES publications(id),
  tag_id TEXT NOT NULL REFERENCES tags(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (publication_id, tag_id)
);
CREATE INDEX publication_tags_tag ON publication_tags(tag_id);

-- The folder of a picture, or null (the root). An id with no folder any more reads as the root.
ALTER TABLE publications ADD COLUMN folder_id TEXT;
CREATE INDEX publications_folder ON publications(owner_id, folder_id);
-- Deleting many pictures at once asks which masters are still used (src/share.js, dropFilesMany).
CREATE INDEX publications_master ON publications(master_key);
