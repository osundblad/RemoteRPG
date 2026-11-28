-- When a state set for a number of turns counts one down: at each new turn or round, as before, or in a fight at the
-- start or the end of its PC/NPC's turn.
ALTER TABLE campaign_state ADD COLUMN counts_at TEXT NOT NULL DEFAULT 'NEW_ROUND';
-- The entry of the map's fight on whose turns a token's state counts down ("until the end of the caster's next
-- turn"), rather than its own PC/NPC's; null for its own.
ALTER TABLE token_state ADD COLUMN turn_of UUID;
