-- Light: objects that shine and tokens that carry a light (Light, as JSON; null for none), how far a token sees in the
-- dark, maps that are dark, and the PCs' fields of vision where it is lit (see Sights), null for fog from before.
ALTER TABLE map_object ADD COLUMN light TEXT;
ALTER TABLE token ADD COLUMN light TEXT;
ALTER TABLE token ADD COLUMN dark_sight INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_map ADD COLUMN dark BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE game_map ADD COLUMN ambient_light VARCHAR(7) NOT NULL DEFAULT '#1c1e2c';
ALTER TABLE game_map ADD COLUMN baked_lighting BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE fog_state ADD COLUMN lit_sight BYTEA;
