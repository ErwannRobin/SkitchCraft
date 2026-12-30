-- SkitchCraft Cloud (issue #258): a shared picture with one version per language. Additive only (S8): the previous
-- Worker never reads these columns.

-- A version in another language is a publication of its own (moderation, renditions, storage and account deletion apply
-- to it as to any other), tied to the main one by `base_id` (its internal id). It is never listed: it follows the main one.
ALTER TABLE publications ADD COLUMN base_id TEXT;
-- The language of the picture's texts (a code of public/locales/index.js), or null when the app did not say.
ALTER TABLE publications ADD COLUMN lang TEXT;
CREATE INDEX publications_base ON publications (base_id) WHERE base_id IS NOT NULL;
