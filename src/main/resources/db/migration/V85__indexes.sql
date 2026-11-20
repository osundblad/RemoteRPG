-- Indexes for what is looked up or deleted by these columns. A sheet change finds the tokens of its character
-- (token.character_id) several times, and without an index each look scanned every token of every campaign. Deleting
-- a participant, campaign state or stat, hit location or table, user or library picture looked through the rows that
-- point at it (foreign keys) by scanning their tables too.
CREATE INDEX token_character_idx ON token (character_id);
CREATE INDEX token_owner_participant_idx ON token (owner_participant_id);
CREATE INDEX token_state_state_idx ON token_state (state_id);
CREATE INDEX character_stat_stat_idx ON character_stat (stat_id);
CREATE INDEX character_location_hp_location_idx ON character_location_hp (location_id);
CREATE INDEX character_sheet_hit_location_table_idx ON character_sheet (hit_location_table_id);
CREATE INDEX game_session_owner_user_idx ON game_session (owner_user_id);
CREATE INDEX image_library_image_idx ON image (library_image_id);
CREATE INDEX library_image_uploaded_by_idx ON library_image (uploaded_by);
