-- The colour the GM picked for a wall, door or secret door. Null for walls drawn before colours existed: those keep
-- the old look (red walls for the GM, orange and green doors).
ALTER TABLE wall ADD COLUMN color VARCHAR(9);
