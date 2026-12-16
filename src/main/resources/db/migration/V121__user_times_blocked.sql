-- How many times each user has been blocked. A sign-in or campaign login of theirs counts only while this is what it
-- was when it was made, so none made before a block works again once the user is let back in. Those blocked now start
-- at 1, so that their sign-ins and logins from before (which count as made at 0) never come back either.
ALTER TABLE app_user ADD COLUMN times_blocked integer NOT NULL DEFAULT 0;
UPDATE app_user SET times_blocked = 1 WHERE status = 'BLOCKED';
