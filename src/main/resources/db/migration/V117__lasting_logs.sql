-- Logs that last: the dice rolls and the fights' logs, kept for a year so that past sessions can be read back (and
-- outlive restarts), and recaps, handouts that tell what happened in a past session. (session_id is the campaign,
-- game_session, as everywhere.)

-- A roll in a campaign's dice log, as RollDto has it (roll), with what it is found by: when, by whom, and whether it is
-- hidden (seen by the GM and the roller only; revealing it rewrites the roll too). Rolls the GM makes in the player view
-- are not kept. participant_id has no foreign key: a roll keeps the name it was rolled under after its roller leaves.
-- deleted_at: the GM deleted the past session it is in; it is put back by an undo, and removed for good a day later.
-- Gone with its campaign, and a year after it was rolled.
CREATE TABLE dice_roll
(
    id             UUID PRIMARY KEY,
    session_id     UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    at             TIMESTAMPTZ NOT NULL,
    participant_id UUID,
    hidden         BOOLEAN     NOT NULL,
    roll           JSONB       NOT NULL,
    deleted_at     TIMESTAMPTZ
);
CREATE INDEX dice_roll_campaign ON dice_roll (session_id, at);
CREATE INDEX dice_roll_at ON dice_roll (at);

-- A fight, from Start fight to its end, on a map: its log's lines are found by it. ended_at is null while it goes on.
-- map_id has no foreign key: the log stays when the map is deleted. deleted_at as for rolls (a fight going on is never
-- deleted). Gone with its campaign, and a year after it started.
CREATE TABLE fight
(
    id         UUID PRIMARY KEY,
    session_id UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    map_id     UUID        NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at   TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ
);
CREATE INDEX fight_campaign ON fight (session_id, started_at);
CREATE INDEX fight_map ON fight (map_id);
CREATE INDEX fight_started ON fight (started_at);

-- A line of a fight's log ("Round 2", "Orc 1's turn", "Stunned is over: Orc 2"): when, in which round, what, and
-- whether only the GM may know it. seq keeps the lines of one moment in the order they were written. Gone with its
-- fight.
CREATE TABLE fight_log_line
(
    seq      BIGSERIAL PRIMARY KEY,
    fight_id UUID         NOT NULL REFERENCES fight (id) ON DELETE CASCADE,
    at       TIMESTAMPTZ  NOT NULL,
    round    INTEGER      NOT NULL,
    text     VARCHAR(400) NOT NULL,
    gm_only  BOOLEAN      NOT NULL
);
CREATE INDEX fight_log_line_fight ON fight_log_line (fight_id, seq);

-- A recap is a handout that tells what happened in a past session: recap_of is when that session started (null for an
-- ordinary handout). Recaps are listed under their own heading, newest first. discord_post: when a recap is first
-- shown to every player, its text is posted in the campaign's Discord channel.
ALTER TABLE handout ADD COLUMN recap_of TIMESTAMPTZ;
ALTER TABLE handout ADD COLUMN discord_post BOOLEAN NOT NULL DEFAULT FALSE;
