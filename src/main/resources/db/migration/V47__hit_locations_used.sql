-- Whether the campaign's hit locations are used; when not, they are kept for when the GM turns them back on.
ALTER TABLE game_session ADD COLUMN hit_locations_used BOOLEAN NOT NULL DEFAULT TRUE;
