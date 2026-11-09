-- Turn tracking per map: off by default; while on, the map counts turns and tokens are marked once they have acted.
ALTER TABLE game_map ADD COLUMN turns_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE game_map ADD COLUMN turn INT NOT NULL DEFAULT 1;
ALTER TABLE token ADD COLUMN acted BOOLEAN NOT NULL DEFAULT FALSE;
