-- Clocks: named circles of segments the GM fills one at a time, a danger coming closer ("Guards alerted") or a goal
-- getting nearer ("Win the Duke's trust"), on no map. Hidden from the players until shown; a shown one may also be
-- pinned on the board for everybody (pinned), and be one the players may fill too (players_fill).
CREATE TABLE clock (
    id           UUID PRIMARY KEY,
    session_id   UUID         NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name         VARCHAR(100) NOT NULL DEFAULT '',
    segments     INTEGER      NOT NULL DEFAULT 4,
    filled       INTEGER      NOT NULL DEFAULT 0,
    kind         VARCHAR(10)  NOT NULL DEFAULT 'DANGER',
    shown        BOOLEAN      NOT NULL DEFAULT FALSE,
    pinned       BOOLEAN      NOT NULL DEFAULT FALSE,
    players_fill BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX clock_session_idx ON clock (session_id);
