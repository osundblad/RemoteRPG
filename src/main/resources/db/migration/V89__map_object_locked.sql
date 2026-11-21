-- Objects locked in place: nobody moves or turns them on the map, the GM included, until the GM unlocks them. Existing
-- objects are not locked.
ALTER TABLE map_object ADD COLUMN locked BOOLEAN NOT NULL DEFAULT FALSE;
