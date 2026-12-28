-- A picture the GM paints a travel map over, for the GMs only: one of the campaign's (kept without a foreign key, as
-- every use of a picture is), how large it is drawn and where. All four are null without one.
ALTER TABLE travel_map ADD COLUMN picture_id UUID;
ALTER TABLE travel_map ADD COLUMN picture_scale DOUBLE PRECISION;
ALTER TABLE travel_map ADD COLUMN picture_offset_x INTEGER;
ALTER TABLE travel_map ADD COLUMN picture_offset_y INTEGER;

-- A bit for each hex, as explored: whether the GM has painted it, so that it hides the picture. Those of the maps there
-- are count as painted.
ALTER TABLE travel_map ADD COLUMN painted BYTEA;
UPDATE travel_map SET painted = decode(repeat('ff', (columns * rows + 7) / 8), 'hex');
ALTER TABLE travel_map ALTER COLUMN painted SET NOT NULL;

-- Three bytes for each hex: the roads along the inside of its six sides, a byte for the first half of each and one for the
-- second, and those from its corners in to its middle (see domain/TravelMap).
ALTER TABLE travel_map ADD COLUMN side_roads BYTEA;
UPDATE travel_map SET side_roads = decode(repeat('00', 3 * columns * rows), 'hex');
ALTER TABLE travel_map ALTER COLUMN side_roads SET NOT NULL;

-- Where in its hex a site is: 0 in the middle, 1 to 6 at a corner (see domain/TravelSite).
ALTER TABLE travel_site ADD COLUMN place INTEGER NOT NULL DEFAULT 0;
ALTER TABLE travel_site ALTER COLUMN place DROP DEFAULT;
