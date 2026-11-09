-- Pictures placed on a map (furniture, chests, carts). Hidden from players until revealed; the GM decides whether the
-- players may move and rotate them. Width and height are in board squares and may be fractions.
CREATE TABLE map_object (
    id               UUID PRIMARY KEY,
    session_id       UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    map_id           UUID             NOT NULL REFERENCES game_map (id) ON DELETE CASCADE,
    name             VARCHAR(50)      NOT NULL,
    image_id         UUID             NOT NULL,
    x                DOUBLE PRECISION NOT NULL,
    y                DOUBLE PRECISION NOT NULL,
    width            DOUBLE PRECISION NOT NULL,
    height           DOUBLE PRECISION NOT NULL,
    rotation         DOUBLE PRECISION NOT NULL DEFAULT 0,
    players_can_move BOOLEAN          NOT NULL DEFAULT FALSE,
    revealed         BOOLEAN          NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ      NOT NULL
);
CREATE INDEX map_object_map_idx ON map_object (map_id);
CREATE INDEX map_object_session_idx ON map_object (session_id);
