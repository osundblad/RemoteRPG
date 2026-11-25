-- How bright a dark map's ambient light must be, in percent, for the PCs to see some way without lights.
ALTER TABLE game_map ADD COLUMN ambient_sight INTEGER NOT NULL DEFAULT 25;
