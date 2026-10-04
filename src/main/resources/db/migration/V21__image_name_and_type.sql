-- Images gain a human name (the uploaded filename minus extension) and a type.
ALTER TABLE image ADD COLUMN name VARCHAR(100) NOT NULL DEFAULT 'image';
ALTER TABLE image ADD COLUMN type VARCHAR(16) NOT NULL DEFAULT 'TOKEN';

-- Existing images currently used as a map background are backfilled as backgrounds; the rest stay tokens.
UPDATE image SET type = 'BACKGROUND'
WHERE id IN (SELECT map_image_id FROM game_map WHERE map_image_id IS NOT NULL);
