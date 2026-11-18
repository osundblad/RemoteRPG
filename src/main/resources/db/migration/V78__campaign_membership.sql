-- Campaign membership (see AccessControl.md): a participant may be a signed-in user, at most once per campaign;
-- guests have none. A campaign has an owner: the user who created it. Campaigns from before accounts are given to the
-- first superadmin when they sign in.
ALTER TABLE participant ADD COLUMN user_id UUID REFERENCES app_user (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX participant_session_user ON participant (session_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX participant_user ON participant (user_id) WHERE user_id IS NOT NULL;

ALTER TABLE game_session ADD COLUMN owner_user_id UUID REFERENCES app_user (id) ON DELETE SET NULL;
