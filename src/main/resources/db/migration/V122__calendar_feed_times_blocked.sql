-- How many times its user had been blocked when a calendar address was made (app_user.times_blocked; 0 for a guest's):
-- it shows their sessions only while that is still so and they are not blocked, as their sign-ins and campaign logins.
-- The addresses made before count as made at 0, so those of the users blocked now (counted 1 by V121) show nothing
-- once they are let back in, who get a new one when they ask for it.
ALTER TABLE calendar_feed ADD COLUMN times_blocked integer NOT NULL DEFAULT 0;

-- For a place's calendar address, the user whose place it was when it was made (null for a guest's): it shows the
-- place's sessions only while the place is still theirs. Those made before were all made as guests' places.
ALTER TABLE calendar_feed ADD COLUMN place_user_id uuid;

-- The addresses made for an owner lately, counted for the limit on making new ones, and those replaced long ago, which
-- are deleted (see CalendarFeeds)
CREATE INDEX calendar_feed_user_made ON calendar_feed (user_id, created_at) WHERE user_id IS NOT NULL;
CREATE INDEX calendar_feed_participant_made ON calendar_feed (participant_id, created_at)
    WHERE participant_id IS NOT NULL;
CREATE INDEX calendar_feed_replaced ON calendar_feed (replaced_at) WHERE replaced_at IS NOT NULL;
