-- GM-authored notes placed on a map, shown as a booklet. Hidden from players until revealed.
CREATE TABLE note (
    id          UUID PRIMARY KEY,
    session_id  UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    map_id      UUID             NOT NULL REFERENCES game_map (id) ON DELETE CASCADE,
    title       VARCHAR(100)     NOT NULL DEFAULT '',
    player_text VARCHAR(10000)   NOT NULL DEFAULT '',
    gm_text     VARCHAR(10000)   NOT NULL DEFAULT '',
    x           DOUBLE PRECISION NOT NULL,
    y           DOUBLE PRECISION NOT NULL,
    revealed    BOOLEAN          NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ      NOT NULL
);
CREATE INDEX note_map_idx ON note (map_id);
CREATE INDEX note_session_idx ON note (session_id);
