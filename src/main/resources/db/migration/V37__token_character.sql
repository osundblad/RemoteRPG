-- A token and its copies on other maps share a character id, so a copy is recognized whatever it is renamed to.
-- Copies made so far were not linked: treat tokens of a campaign with the same type, name and owner as copies of
-- the oldest of them, which is how the copy list matched them until now.
ALTER TABLE token ADD COLUMN character_id UUID;
UPDATE token t SET character_id = (
    SELECT f.id FROM token f
    WHERE f.session_id = t.session_id
      AND f.type = t.type
      AND lower(trim(f.label)) = lower(trim(t.label))
      AND f.owner_participant_id IS NOT DISTINCT FROM t.owner_participant_id
    ORDER BY f.created_at, f.id
    LIMIT 1);
ALTER TABLE token ALTER COLUMN character_id SET NOT NULL;
