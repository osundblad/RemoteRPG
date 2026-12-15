-- How high a PC or NPC token is above the ground, in whole squares (below it when negative: burrowing, under water,
-- in a pit); 0, on the ground, for those from before.
ALTER TABLE token ADD COLUMN elevation INTEGER NOT NULL DEFAULT 0;
