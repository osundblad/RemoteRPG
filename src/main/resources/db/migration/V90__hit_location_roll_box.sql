-- Where the button that rolls a hit location sits in a table's figure of a body, in grid cells (in halves); all null
-- when the figure has no roll button, as in existing tables.
ALTER TABLE hit_location_table ADD COLUMN roll_box_x DOUBLE PRECISION;
ALTER TABLE hit_location_table ADD COLUMN roll_box_y DOUBLE PRECISION;
ALTER TABLE hit_location_table ADD COLUMN roll_box_w DOUBLE PRECISION;
ALTER TABLE hit_location_table ADD COLUMN roll_box_h DOUBLE PRECISION;
