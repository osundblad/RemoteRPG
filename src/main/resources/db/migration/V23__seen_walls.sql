-- The walls the PCs have actually looked at (16-byte wall ids, one after another). Players only know these.
ALTER TABLE fog_state ADD COLUMN seen_walls BYTEA NOT NULL DEFAULT ''::bytea;
