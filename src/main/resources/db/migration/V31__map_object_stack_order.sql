-- The order objects are drawn in on their map: a higher stack_order is drawn on top. Existing objects keep the order
-- they were added in.
ALTER TABLE map_object ADD COLUMN stack_order INTEGER NOT NULL DEFAULT 0;
UPDATE map_object o
SET stack_order = r.n
FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY map_id ORDER BY created_at) AS n FROM map_object) r
WHERE o.id = r.id;
