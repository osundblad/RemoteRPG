-- The way a token faces, clockwise in degrees, like a map object.
ALTER TABLE token ADD COLUMN rotation DOUBLE PRECISION NOT NULL DEFAULT 0;
