-- Experience the GM has given in a skill and the player does not see until the GM grants it.
ALTER TABLE character_skill ADD COLUMN held_experience INT NOT NULL DEFAULT 0;
