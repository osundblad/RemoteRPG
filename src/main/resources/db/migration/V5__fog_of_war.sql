ALTER TABLE game_session ADD COLUMN world_width INT NOT NULL DEFAULT 2100;
ALTER TABLE game_session ADD COLUMN world_height INT NOT NULL DEFAULT 1400;
ALTER TABLE game_session ADD COLUMN fog_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE game_session ADD COLUMN auto_recalculate_fog BOOLEAN NOT NULL DEFAULT FALSE;

-- How far a PC token sees, in board grid cells. 0 means the token provides no vision.
ALTER TABLE token ADD COLUMN vision_radius INT NOT NULL DEFAULT 6;

CREATE TABLE wall (
    id         UUID PRIMARY KEY,
    session_id UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    x1         DOUBLE PRECISION NOT NULL,
    y1         DOUBLE PRECISION NOT NULL,
    x2         DOUBLE PRECISION NOT NULL,
    y2         DOUBLE PRECISION NOT NULL,
    kind       VARCHAR(10)      NOT NULL,
    door_open  BOOLEAN          NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ      NOT NULL
);
CREATE INDEX wall_session_idx ON wall (session_id);

-- Bitmaps over the board: what the PCs see right now, and everything they have ever seen.
CREATE TABLE fog_state (
    session_id UUID PRIMARY KEY REFERENCES game_session (id) ON DELETE CASCADE,
    visible    BYTEA       NOT NULL,
    explored   BYTEA       NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);
