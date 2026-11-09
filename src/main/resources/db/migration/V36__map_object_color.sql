-- The color an object is drawn in when it has no image (or until the image has loaded).
-- Existing objects keep the grey they were drawn in so far.
ALTER TABLE map_object ADD COLUMN color VARCHAR(7) NOT NULL DEFAULT '#808080';
