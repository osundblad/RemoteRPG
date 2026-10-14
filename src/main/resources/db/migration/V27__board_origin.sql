-- Where the board's top left corner is, in pixels (always whole squares). Growing the board up or left moves the
-- corner instead of the tokens, walls and drawings, so nothing on the map has to be rewritten.
ALTER TABLE game_map ADD COLUMN origin_x INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_map ADD COLUMN origin_y INTEGER NOT NULL DEFAULT 0;
