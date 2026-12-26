-- When the campaign's owner deleted their account and left it to those in it (see AccessControl.md); null while somebody
-- owns it, and for one that never had an owner.
ALTER TABLE game_session ADD COLUMN owner_left_at TIMESTAMPTZ;
