-- Where each hit location's box sits in the campaign's figure of a body (grid cells, all four set or none), and
-- whether damage to a hit location also comes off Total HP.
ALTER TABLE hit_location ADD COLUMN box_x INT;
ALTER TABLE hit_location ADD COLUMN box_y INT;
ALTER TABLE hit_location ADD COLUMN box_w INT;
ALTER TABLE hit_location ADD COLUMN box_h INT;
ALTER TABLE game_session ADD COLUMN locations_reduce_total BOOLEAN NOT NULL DEFAULT FALSE;
