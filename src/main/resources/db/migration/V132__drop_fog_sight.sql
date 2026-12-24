-- The PCs' exact fields of vision are neither kept nor sent any more: the edge of the view is drawn from the fog cells.
ALTER TABLE fog_state DROP COLUMN sight;
ALTER TABLE fog_state DROP COLUMN lit_sight;
