-- A hit location table may be rolled on in several ways (melee, ranged, ...), each with its own die and its own range
-- of it per location. The table's die becomes its one hit roll, named Melee, kept as JSON with the others to come
-- ([{"name": ..., "die": ...}, ...]), and each location's range becomes its range of that roll, in a list parallel to
-- the table's ([{"from": ..., "to": ...}, ...], null where a roll never hits the location).
ALTER TABLE hit_location_table ADD COLUMN rolls TEXT;
UPDATE hit_location_table SET rolls = json_build_array(json_build_object('name', 'Melee', 'die', die))::text;
ALTER TABLE hit_location_table ALTER COLUMN rolls SET NOT NULL;
ALTER TABLE hit_location_table DROP COLUMN die;

ALTER TABLE hit_location ADD COLUMN rolls TEXT;
UPDATE hit_location SET rolls = json_build_array(json_build_object('from', roll_from, 'to', roll_to))::text;
ALTER TABLE hit_location ALTER COLUMN rolls SET NOT NULL;
ALTER TABLE hit_location DROP COLUMN roll_from;
ALTER TABLE hit_location DROP COLUMN roll_to;
