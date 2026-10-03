CREATE TABLE image (
    id           UUID PRIMARY KEY,
    session_id   UUID         NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    data         BYTEA        NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL
);

CREATE TABLE game_session (
    id           UUID PRIMARY KEY,
    name         VARCHAR(100) NOT NULL,
    join_code    VARCHAR(16)  NOT NULL UNIQUE,
    map_image_id UUID,
    created_at   TIMESTAMPTZ  NOT NULL
);

CREATE TABLE participant (
    id           UUID PRIMARY KEY,
    session_id   UUID         NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    display_name VARCHAR(50)  NOT NULL,
    role         VARCHAR(10)  NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX participant_session_idx ON participant (session_id);

CREATE TABLE token (
    id                   UUID PRIMARY KEY,
    session_id           UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    type                 VARCHAR(10)      NOT NULL,
    label                VARCHAR(50)      NOT NULL,
    x                    DOUBLE PRECISION NOT NULL,
    y                    DOUBLE PRECISION NOT NULL,
    color                VARCHAR(9)       NOT NULL,
    owner_participant_id UUID REFERENCES participant (id) ON DELETE SET NULL,
    image_id             UUID,
    created_at           TIMESTAMPTZ      NOT NULL
);
CREATE INDEX token_session_idx ON token (session_id);

CREATE TABLE stroke (
    id         UUID PRIMARY KEY,
    session_id UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    color      VARCHAR(9)       NOT NULL,
    width      DOUBLE PRECISION NOT NULL,
    points     TEXT             NOT NULL,
    created_at TIMESTAMPTZ      NOT NULL
);
CREATE INDEX stroke_session_idx ON stroke (session_id, created_at);
