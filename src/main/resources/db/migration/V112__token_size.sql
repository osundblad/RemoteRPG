-- Token sizes: how many squares across a PC or NPC token is (½, 1, 2, 3 or 4; see TokenSize), 1 for those from before.
ALTER TABLE token ADD COLUMN size DOUBLE PRECISION NOT NULL DEFAULT 1;
