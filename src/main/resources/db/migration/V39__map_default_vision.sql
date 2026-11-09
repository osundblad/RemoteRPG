-- The vision, in squares, a PC gets when the GM activates its vision without choosing a range. Existing maps keep the
-- 6 squares used so far.
ALTER TABLE game_map ADD COLUMN default_vision_radius INT NOT NULL DEFAULT 6;
