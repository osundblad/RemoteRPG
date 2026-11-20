-- A second picture drawn over the tokens (a tree's crown, a house's roof), see-through while a token is under it.
-- Existing objects have none.
ALTER TABLE map_object ADD COLUMN overhead_image_id UUID;
