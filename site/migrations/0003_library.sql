-- SkitchCraft Cloud: full sync and the web library (docs/decisions.md D22).

-- Full sync: the editable `.skitchcraft` document of a publication, private to its owner (never served on a public
-- address). Its redactions are burned into its picture by the app before upload. Counted in the owner's storage.
ALTER TABLE publications ADD COLUMN document_key TEXT;
ALTER TABLE publications ADD COLUMN document_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE publications ADD COLUMN document_updated_at INTEGER;

-- The web library (/library): a browser signed in to an owner. Only the hash of the cookie's value is stored.
CREATE TABLE web_sessions (
  id_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX web_sessions_owner ON web_sessions(owner_id);

-- One-time links that sign a browser in: made by the app for its owner ('app', a few minutes), or mailed to an
-- address from the web sign-in form ('mail', 30 minutes; owner_id is null when no account has the address).
CREATE TABLE web_links (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('app', 'mail')),
  owner_id TEXT,
  email TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX web_links_email ON web_links(email, created_at);
CREATE INDEX web_links_ip ON web_links(ip_hash, created_at);
