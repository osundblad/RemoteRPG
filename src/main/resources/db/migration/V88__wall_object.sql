-- A wall can belong to an object (a house's walls, door and windows): it then follows the object when the object is
-- moved, turned, resized, duplicated or deleted. Existing walls belong to none.
ALTER TABLE wall ADD COLUMN object_id UUID;
CREATE INDEX wall_object_idx ON wall (object_id);
