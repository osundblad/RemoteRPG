-- Rejoin keys are kept only as their SHA-256 (64 hex characters), so a copy of the database, such as a backup, cannot
-- be used to come back as anybody. The key itself is handed out when it is made: to whoever joins, and to a GM making
-- a rejoin link, which makes a new one. The keys handed out before keep working.
ALTER TABLE participant ADD COLUMN rejoin_key_hash VARCHAR(64);
UPDATE participant SET rejoin_key_hash = encode(sha256(convert_to(rejoin_key, 'UTF8')), 'hex');
ALTER TABLE participant ALTER COLUMN rejoin_key_hash SET NOT NULL;
CREATE UNIQUE INDEX participant_rejoin_key_hash_idx ON participant (rejoin_key_hash);
ALTER TABLE participant DROP COLUMN rejoin_key;
