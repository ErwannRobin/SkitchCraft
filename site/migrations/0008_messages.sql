-- SkitchCraft Cloud (issue #287 §3.9, package 8): the transactional mails (src/messages.js). Additive only (S8): the
-- previous Worker never reads these columns or this table.

-- The account's language (the app's, from its last sign-in request) and its mail preferences. Only the optional mails
-- can be turned off (decision 21): expiry reminders and storage reminders. 1 = sent, 0 = turned off.
ALTER TABLE accounts ADD COLUMN locale TEXT NOT NULL DEFAULT 'en';
ALTER TABLE accounts ADD COLUMN mail_expiry INTEGER NOT NULL DEFAULT 1;
ALTER TABLE accounts ADD COLUMN mail_storage INTEGER NOT NULL DEFAULT 1;

-- What was mailed, so that a mail is never sent twice: `kind` is the mail (welcome, expiry-30, storage-80, pro-welcome,
-- payment-failed, cancelled, grace-started, grace-3days, grace-ended, …) and `ref` what it was about (a picture and its
-- expiry date, a subscription and its period, a grace period's end, a day). A row is written before the mail is sent
-- and removed when the sending fails, so that a later run tries again. No address, no title: ids and dates only.
CREATE TABLE mails_sent (
  owner_id TEXT NOT NULL REFERENCES owners(id),
  kind TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, kind, ref)
);
CREATE INDEX mails_sent_at ON mails_sent(sent_at);
