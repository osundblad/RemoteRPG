-- A signed-in user's own settings that follow them to every device (UserSettings), as JSON; null while they have
-- chosen none. Deleted with the account.
ALTER TABLE app_user ADD COLUMN settings TEXT;
