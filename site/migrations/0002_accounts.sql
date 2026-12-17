-- SkitchCraft Cloud, stage 2 (issue #243): accounts (sign-in by e-mail link), plans (Free, Pro), the watermark and
-- the Stripe subscription. Apply like 0001 (docs: site/README.md). Times are milliseconds since 1970 (UTC).

-- An account is an owner of kind 'account' with an e-mail address. The first device that signs in with an address
-- becomes that account (same owner, same namespace, nothing moves); a later device is merged into it (its publications
-- move, its namespace redirects, its key now acts for the account).
CREATE TABLE accounts (
  owner_id TEXT PRIMARY KEY REFERENCES owners(id),
  -- Lowercase, trimmed.
  email TEXT NOT NULL UNIQUE,
  stripe_customer_id TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  last_sign_in_at INTEGER NOT NULL
);

-- A sign-in asked from the app: a link is mailed; the person confirms it on the web page (a POST, so that a mail
-- scanner opening the link signs nobody in); the app that asked polls with its device key and is signed in.
-- Only hashes of the link token are kept. `code` is shown both in the app and on the web page, to check they match.
CREATE TABLE sign_ins (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  code TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'done', 'cancelled')),
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  confirmed_at INTEGER
);
CREATE INDEX sign_ins_email ON sign_ins(email, created_at);
CREATE INDEX sign_ins_key ON sign_ins(key_hash, created_at);

-- The device keys of an account, with what the app said it runs on (for the list of devices).
ALTER TABLE device_keys ADD COLUMN label TEXT NOT NULL DEFAULT '';

-- When the plan last changed, and until when an owner back on Free may still publish over the Free storage.
ALTER TABLE owners ADD COLUMN plan_changed_at INTEGER;
ALTER TABLE owners ADD COLUMN quota_grace_until INTEGER;

-- Stage 1 publications keep no watermark when their owner stays Free (issue #243, open question 8): the watermark is
-- for publications made from stage 2 on. A plan change never touches an exempt publication.
ALTER TABLE publications ADD COLUMN watermark_exempt INTEGER NOT NULL DEFAULT 0;
UPDATE publications SET watermark_exempt = 1;

-- The Stripe subscription of an account, as Stripe last described it. The plan follows its status.
CREATE TABLE subscriptions (
  owner_id TEXT PRIMARY KEY REFERENCES owners(id),
  stripe_subscription_id TEXT NOT NULL UNIQUE,
  stripe_customer_id TEXT NOT NULL,
  status TEXT NOT NULL,
  price_id TEXT NOT NULL DEFAULT '',
  interval TEXT NOT NULL DEFAULT '',
  current_period_end INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- Stripe events already handled (Stripe may send one more than once).
CREATE TABLE stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
