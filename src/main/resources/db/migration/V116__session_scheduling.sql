-- Session scheduling: the sessions a campaign's GMs plan, the players who say they can't make one, and the personal
-- calendar feeds that keep them in people's calendars. (session_id is the campaign, game_session, as everywhere.)

-- A planned session: when it starts, how many minutes it lasts, and the time zone it was planned in (the campaign's
-- clock: shown as "19:00 Stockholm" to those whose clocks differ, and where planning the next one counts a week on).
-- moved_from is its start before it was last moved, shown until that time has passed; cancelled_at keeps a cancelled
-- one, marked so, until its start has passed. sequence is its iCalendar SEQUENCE, raised when its time changes or it is
-- cancelled, so calendars replace their copy; changed_at is when that last happened, updated_at any change at all.
-- day_reminded_at and hours_reminded_at are when its reminders were posted in Discord (or passed over), so that none
-- is posted twice, also across a restart. Gone with its campaign.
CREATE TABLE planned_session
(
    id                UUID PRIMARY KEY,
    session_id        UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    starts_at         TIMESTAMPTZ NOT NULL,
    minutes           INTEGER     NOT NULL,
    time_zone         VARCHAR(64) NOT NULL,
    note              VARCHAR(200),
    moved_from        TIMESTAMPTZ,
    cancelled_at      TIMESTAMPTZ,
    sequence          INTEGER     NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL,
    changed_at        TIMESTAMPTZ NOT NULL,
    updated_at        TIMESTAMPTZ NOT NULL,
    day_reminded_at   TIMESTAMPTZ,
    hours_reminded_at TIMESTAMPTZ
);
CREATE INDEX planned_session_campaign ON planned_session (session_id, starts_at);
CREATE INDEX planned_session_start ON planned_session (starts_at);

-- The players who said they can't make a planned session. Gone with the session or the player.
CREATE TABLE planned_session_absent
(
    planned_session_id UUID NOT NULL REFERENCES planned_session (id) ON DELETE CASCADE,
    participant_id     UUID NOT NULL REFERENCES participant (id) ON DELETE CASCADE,
    PRIMARY KEY (planned_session_id, participant_id)
);
-- A removed participant's rows go with them (the cascade looks them up by participant).
CREATE INDEX planned_session_absent_participant ON planned_session_absent (participant_id);

-- A personal calendar feed: the sessions of a signed-in user's campaigns (user_id), or of a guest's one campaign
-- (participant_id), as an iCalendar file at an address with token in it, which calendars (Google's, Apple's) fetch
-- without signing in. The token is a secret, as anybody with the address sees the sessions: it goes in the address's
-- query (?key=, which the server's access log leaves out), and is shown to its owner only. replaced_at: its owner made
-- a new address, after which this one shows an empty calendar for a while (so calendars drop what they had) and then
-- answers Gone. google_fetched_at and other_fetched_at are when Google's calendar, and any other, last fetched it.
-- A user's feeds go with the user; a guest's has no foreign key, so a guest who is removed from the campaign leaves an
-- address that shows an empty calendar rather than one that is not found (which calendars would keep showing as it
-- was).
CREATE TABLE calendar_feed
(
    id                UUID PRIMARY KEY,
    token             VARCHAR(64) NOT NULL UNIQUE,
    user_id           UUID REFERENCES app_user (id) ON DELETE CASCADE,
    participant_id    UUID,
    created_at        TIMESTAMPTZ NOT NULL,
    replaced_at       TIMESTAMPTZ,
    google_fetched_at TIMESTAMPTZ,
    other_fetched_at  TIMESTAMPTZ,
    CONSTRAINT calendar_feed_whose CHECK ((user_id IS NULL) <> (participant_id IS NULL))
);
CREATE UNIQUE INDEX calendar_feed_user ON calendar_feed (user_id) WHERE replaced_at IS NULL AND user_id IS NOT NULL;
CREATE UNIQUE INDEX calendar_feed_participant ON calendar_feed (participant_id)
    WHERE replaced_at IS NULL AND participant_id IS NOT NULL;
