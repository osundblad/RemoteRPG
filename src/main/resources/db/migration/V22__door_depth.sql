-- How deep (in world pixels) doors are drawn as rectangles; a campaign-wide, GM-configurable look.
ALTER TABLE game_session ADD COLUMN door_depth INT NOT NULL DEFAULT 16;
