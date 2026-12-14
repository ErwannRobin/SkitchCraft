-- SkitchCraft Cloud, stage 1 (issue #243): published pictures, their owners and the protections.
-- Apply with: npx wrangler d1 migrations apply skitchcraft-share --remote   (preview: skitchcraft-share-preview)
-- Times are milliseconds since 1970 (UTC). Internal ids are random hex and never appear in a public address.

-- An owner is a device (stage 1) or, later, an account. Publications belong to an owner, not to a key, so an account
-- can claim a device's publications by moving them, keeping their public ids and addresses.
CREATE TABLE owners (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'device' CHECK (kind IN ('device', 'account')),
  -- Canonical public namespace (/@<namespace>): `u-…` for anonymous owners, a username later. Old ones stay in
  -- namespace_aliases and redirect here.
  namespace TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'suspended')),
  -- Who sees the list of publications on /@<namespace>: nobody in stage 1.
  profile_visibility TEXT NOT NULL DEFAULT 'unlisted' CHECK (profile_visibility IN ('unlisted', 'public')),
  -- Set when an account claims this device owner (stage 2): its publications have moved to that owner.
  merged_into TEXT,
  created_at INTEGER NOT NULL
);

-- Device keys: only the SHA-256 of the 256-bit key is stored.
CREATE TABLE device_keys (
  key_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX device_keys_owner ON device_keys(owner_id);

-- Former namespaces (a username change, a claimed device): they redirect to the owner's canonical namespace.
CREATE TABLE namespace_aliases (
  namespace TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE publications (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  -- Canonical slug in the owner's namespace; former slugs in slug_aliases.
  slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'deleted', 'removed')),
  title TEXT NOT NULL DEFAULT '',
  -- Master: the flattened picture as uploaded (private). Logical size and facts are the master's.
  format TEXT NOT NULL CHECK (format IN ('png', 'jpeg', 'webp')),
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  master_key TEXT NOT NULL,
  -- Rendition: what the public addresses serve, made from the master by `recipe` ('none' in stage 1: the rendition
  -- is the master's object). `rendition_version` changes with every new rendition (cache keys and ETags).
  recipe TEXT NOT NULL DEFAULT 'none',
  rendition_key TEXT NOT NULL,
  rendition_format TEXT NOT NULL,
  rendition_width INTEGER NOT NULL,
  rendition_height INTEGER NOT NULL,
  rendition_bytes INTEGER NOT NULL,
  rendition_version TEXT NOT NULL,
  sidecar_key TEXT,
  sidecar_version INTEGER,
  app_version TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_viewed_at INTEGER,
  expires_at INTEGER,
  ended_at INTEGER,
  end_reason TEXT,
  -- 1 once the stored files of an ended publication are gone (at once when deleted or removed, after a grace period
  -- when expired).
  files_dropped INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  raw_hits INTEGER NOT NULL DEFAULT 0,
  -- Traffic of the current UTC day (`traffic_day`, YYYY-MM-DD), for the per-publication ceiling.
  traffic_day TEXT NOT NULL DEFAULT '',
  hits_today INTEGER NOT NULL DEFAULT 0,
  bytes_today INTEGER NOT NULL DEFAULT 0,
  UNIQUE (owner_id, slug)
);
CREATE INDEX publications_owner ON publications(owner_id, created_at);
CREATE INDEX publications_hash ON publications(content_hash);
CREATE INDEX publications_expiry ON publications(status, expires_at);
CREATE INDEX publications_rendition ON publications(rendition_key);

CREATE TABLE slug_aliases (
  owner_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  publication_id TEXT NOT NULL REFERENCES publications(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, slug)
);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  publication_id TEXT NOT NULL REFERENCES publications(id),
  reason TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  created_at INTEGER NOT NULL
);
CREATE INDEX reports_status ON reports(status, created_at);

-- Content that cannot be uploaded again (SHA-256 of the file).
CREATE TABLE blocked_hashes (
  content_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Security events and rate-limit counts: uploads, new devices, refusals, deletions, removals. The address is a salted
-- hash; rows are deleted after 30 days by the scheduled job.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  owner_id TEXT,
  ip_hash TEXT,
  bytes INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX events_kind_time ON events(kind, created_at);
CREATE INDEX events_owner ON events(owner_id, kind, created_at);
CREATE INDEX events_ip ON events(ip_hash, kind, created_at);
