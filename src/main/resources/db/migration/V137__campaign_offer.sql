-- The user the campaign's owner offers it to, a game master of it, until they answer (see AccessControl.md); null while
-- it is offered to nobody.
ALTER TABLE game_session ADD COLUMN offered_to_user_id UUID REFERENCES app_user (id) ON DELETE SET NULL;
CREATE INDEX game_session_offered_to ON game_session (offered_to_user_id) WHERE offered_to_user_id IS NOT NULL;
