-- SkitchCraft Cloud (issue #287, 5.3 F and H): more facts of a publication, for the library.
-- Additive only (S8): the previous Worker never reads these columns and keeps working.

-- When its facts last changed (a new title, a new editable copy); null: never since it was published.
ALTER TABLE publications ADD COLUMN updated_at INTEGER;
-- The `.skitchcraft` version of its editable copy (null: none, or sent before the version was recorded: version 1).
ALTER TABLE publications ADD COLUMN document_version INTEGER;
