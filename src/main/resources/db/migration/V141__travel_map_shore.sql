-- A picture the GM paints a travel map over, for the GMs only: one of the campaign's (kept without a foreign key, as
-- every use of a picture is), how large it is drawn and where. All four are null without one.
ALTER TABLE travel_map ADD COLUMN picture_id UUID;
ALTER TABLE travel_map ADD COLUMN picture_scale DOUBLE PRECISION;
ALTER TABLE travel_map ADD COLUMN picture_offset_x INTEGER;
ALTER TABLE travel_map ADD COLUMN picture_offset_y INTEGER;

-- The columns below may be left out, so that a version from before this one still saves travel maps and sites.

-- A bit for each hex, as explored: whether the GM has painted it, so that it hides the picture. Null: all of them, as on
-- the maps there are.
ALTER TABLE travel_map ADD COLUMN painted BYTEA;

-- A byte for each hex: the roads along the inside of its six sides (see domain/TravelMap). Null: none.
ALTER TABLE travel_map ADD COLUMN side_roads BYTEA;

-- Where in its hex a site is: 0 in the middle, 1 to 6 at a corner (see domain/TravelSite).
ALTER TABLE travel_site ADD COLUMN place INTEGER NOT NULL DEFAULT 0;
