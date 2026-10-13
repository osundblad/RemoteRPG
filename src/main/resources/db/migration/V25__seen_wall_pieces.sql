-- Seen walls are now stored per piece of wall (see SeenWalls). The old list of whole walls cannot be converted, so
-- it is dropped; the walls come back with the next fog recalculation.
UPDATE fog_state SET seen_walls = ''::bytea;
