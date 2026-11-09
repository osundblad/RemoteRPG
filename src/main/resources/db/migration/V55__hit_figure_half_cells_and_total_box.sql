-- Boxes of the figure of a body snap to half cells, and Total HP may have a box of its own in the figure (all four set
-- or none).
ALTER TABLE hit_location ALTER COLUMN box_x TYPE DOUBLE PRECISION;
ALTER TABLE hit_location ALTER COLUMN box_y TYPE DOUBLE PRECISION;
ALTER TABLE hit_location ALTER COLUMN box_w TYPE DOUBLE PRECISION;
ALTER TABLE hit_location ALTER COLUMN box_h TYPE DOUBLE PRECISION;
ALTER TABLE game_session ADD COLUMN total_box_x DOUBLE PRECISION;
ALTER TABLE game_session ADD COLUMN total_box_y DOUBLE PRECISION;
ALTER TABLE game_session ADD COLUMN total_box_w DOUBLE PRECISION;
ALTER TABLE game_session ADD COLUMN total_box_h DOUBLE PRECISION;
