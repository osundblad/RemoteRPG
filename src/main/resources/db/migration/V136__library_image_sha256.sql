-- The SHA-256 of each library picture's bytes, by which an upload that the library has already is found: it is not added
-- again, only its labels are.
ALTER TABLE library_image ADD COLUMN sha256 BYTEA;
UPDATE library_image SET sha256 = sha256(data);
ALTER TABLE library_image ALTER COLUMN sha256 SET NOT NULL;
CREATE INDEX library_image_sha256 ON library_image (sha256);
