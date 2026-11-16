-- Darkness: how many squares a PC inside the object sees, or null for an ordinary object.
ALTER TABLE map_object ADD COLUMN vision_limit INTEGER;
