-- The SHA-256 of each library picture's bytes, by which an upload that the library has already is found: it is not added
-- again, only its labels are. The database works it out, so that it is right whoever writes the picture: a later
-- migration, or the version of the app before this one, which knows no such column.
ALTER TABLE library_image ADD COLUMN sha256 BYTEA NOT NULL GENERATED ALWAYS AS (sha256(data)) STORED;
CREATE INDEX library_image_sha256 ON library_image (sha256);
