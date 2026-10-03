-- A secret that lets a participant come back as themselves (same player, same PCs) after leaving, on any device.
ALTER TABLE participant ADD COLUMN rejoin_key VARCHAR(64);
UPDATE participant SET rejoin_key = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
ALTER TABLE participant ALTER COLUMN rejoin_key SET NOT NULL;
CREATE UNIQUE INDEX participant_rejoin_key_idx ON participant (rejoin_key);
