-- Images gain a folder, e.g. "Monsters/Undead" from the path inside an imported image library. Empty means none.
ALTER TABLE image ADD COLUMN folder VARCHAR(255) NOT NULL DEFAULT '';
