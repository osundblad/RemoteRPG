-- The color of the board where the background picture does not cover it, or of the whole board without a picture.
-- Existing maps keep the dark grey they were drawn in so far.
ALTER TABLE game_map ADD COLUMN background_color VARCHAR(7) NOT NULL DEFAULT '#2b2d36';
