-- Objects the PCs cannot see past, like a boulder or a tall bookcase. Existing objects do not block.
ALTER TABLE map_object ADD COLUMN blocks_vision BOOLEAN NOT NULL DEFAULT FALSE;
