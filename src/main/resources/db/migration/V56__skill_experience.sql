-- GM option: PCs/NPCs collect experience in their skills; and the experience each sheet has in each skill.
ALTER TABLE game_session ADD COLUMN track_experience BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE character_skill ADD COLUMN experience INT NOT NULL DEFAULT 0;
