-- The fog state's version (V96) went with the fog's own cache: the fog is kept in memory with the rest of a campaign's
-- play state now (see CampaignStore), and nothing reads it. The column first, as its default takes the sequence.
ALTER TABLE fog_state DROP COLUMN version;
DROP SEQUENCE fog_state_version;
