-- A deleted campaign waits in the trash for 30 days, where it can be restored; then it is deleted for good. Null while
-- it is not there. One an admin deleted, rather than its owner, only an admin restores.
ALTER TABLE game_session ADD COLUMN trashed_at TIMESTAMPTZ;
ALTER TABLE game_session ADD COLUMN trashed_by_admin BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX game_session_trashed ON game_session (trashed_at) WHERE trashed_at IS NOT NULL;

-- When somebody archived the campaign on their own home page; null while it is among their campaigns there.
ALTER TABLE participant ADD COLUMN archived_at TIMESTAMPTZ;
