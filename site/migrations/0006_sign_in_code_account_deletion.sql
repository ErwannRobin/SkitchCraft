-- SkitchCraft Cloud (issue #287, 5.3 J and K): the typed sign-in code and the deletion of an account. Additive only
-- (S8): the previous Worker never reads the new columns and keeps working.

-- The 6-digit code of the sign-in mail, typed in the app that asked. Only its HMAC is kept (src/account.js, codeHash):
-- the code itself is in the mail only. `code` (the comparison code of stage 2) is no longer written: it stays empty.
-- `code_attempts`: wrong codes typed so far; the fifth cancels the request.
ALTER TABLE sign_ins ADD COLUMN code_hash TEXT;
ALTER TABLE sign_ins ADD COLUMN code_attempts INTEGER NOT NULL DEFAULT 0;

-- A deleted account keeps an empty owner row, so that its device keys (kept as hashes, revoked) answer key_revoked
-- rather than registering again as unknown devices. Everything else of the account is erased (src/account.js,
-- deleteAccount).
ALTER TABLE owners ADD COLUMN deleted_at INTEGER;
