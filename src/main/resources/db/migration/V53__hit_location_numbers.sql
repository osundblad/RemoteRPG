-- A number for each hit location, unique in its campaign, that stays when the location is renamed or moved: settings,
-- sheet and campaign files refer to hit locations by it. Existing locations are numbered in their current order.
ALTER TABLE hit_location ADD COLUMN location_number INT;
UPDATE hit_location h
SET location_number = n.rn
FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY sort_order, id) AS rn FROM hit_location) n
WHERE h.id = n.id;
ALTER TABLE hit_location ALTER COLUMN location_number SET NOT NULL;
ALTER TABLE hit_location ADD CONSTRAINT hit_location_number_unique UNIQUE (session_id, location_number);
