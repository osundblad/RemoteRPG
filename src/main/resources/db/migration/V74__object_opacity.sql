-- How opaque an object is drawn, from 0.1 (faint) to 1 (solid). Existing objects are solid.
ALTER TABLE map_object ADD COLUMN opacity DOUBLE PRECISION NOT NULL DEFAULT 1;
