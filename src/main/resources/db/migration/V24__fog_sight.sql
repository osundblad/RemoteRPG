-- The exact fields of vision of the PCs at the last recalculation, for drawing a sharp fog edge.
ALTER TABLE fog_state ADD COLUMN sight BYTEA NOT NULL DEFAULT ''::bytea;
