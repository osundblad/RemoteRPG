-- NPC tokens are hidden from the players until the GM reveals them. Existing tokens stay visible as before.
ALTER TABLE token ADD COLUMN revealed BOOLEAN NOT NULL DEFAULT TRUE;
