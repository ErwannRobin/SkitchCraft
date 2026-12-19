-- SkitchCraft Cloud (issue #287, 5.3 S): what the health and status routes serve (src/health.js). Additive only (S8):
-- the previous Worker never reads these tables.

-- The last thing the service observed of each part that is not called on every request: `mail` (last sending),
-- `images` (last rendition by Cloudflare Images), `payment` (last Stripe webhook), `daily_job`, `canary`. One row per
-- part, overwritten. `ok` 1 or 0; `ms` the duration when there is one; `detail` a short reason, never personal data
-- (shown in the admin page only). `failed_at`: the last failure, kept when a later run works.
CREATE TABLE service_marks (
  part TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  ms INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  failed_at INTEGER
);

-- The indicators that GET /api/status serves, written every five minutes from Workers Analytics Engine. One row.
CREATE TABLE status_snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL,
  body TEXT NOT NULL
);
