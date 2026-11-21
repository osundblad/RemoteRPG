-- Which write of a map's fog state a row is: every write takes a new value from the sequence, so a value is never
-- given twice, not even to a row deleted and written again (exploration reset). The fog's turn compares it with the
-- version its cache was built from, to use the cache rather than read the bitmaps again.
CREATE SEQUENCE fog_state_version;
ALTER TABLE fog_state ADD COLUMN version BIGINT NOT NULL DEFAULT nextval('fog_state_version');
