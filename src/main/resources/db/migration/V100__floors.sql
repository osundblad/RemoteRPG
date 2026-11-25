-- Floors: closed polygons on a map filled with a repeated texture. Points are as a stroke's, "x,y,x,y,..."; a repeat of the
-- texture covers tile_squares squares across, soft_edge is how far it fades at its edge, in squares. Textures that come with
-- the app are made once a campaign: builtin names the one a picture is of. A floor's picture is stored as a BACKGROUND with
-- floor set, as versions from before floors, which may run on this database again, know no other type for it.
CREATE TABLE map_floor (
    id           UUID PRIMARY KEY,
    session_id   UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    map_id       UUID             NOT NULL REFERENCES game_map (id) ON DELETE CASCADE,
    name         VARCHAR(50)      NOT NULL,
    points       TEXT             NOT NULL,
    image_id     UUID             NOT NULL,
    tile_squares DOUBLE PRECISION NOT NULL,
    rotation     DOUBLE PRECISION NOT NULL DEFAULT 0,
    offset_x     DOUBLE PRECISION NOT NULL DEFAULT 0,
    offset_y     DOUBLE PRECISION NOT NULL DEFAULT 0,
    soft_edge    DOUBLE PRECISION NOT NULL DEFAULT 0,
    opacity      DOUBLE PRECISION NOT NULL DEFAULT 1,
    stack_order  INTEGER          NOT NULL,
    created_at   TIMESTAMPTZ      NOT NULL
);
CREATE INDEX map_floor_map_idx ON map_floor (map_id);
CREATE INDEX map_floor_session_idx ON map_floor (session_id);

ALTER TABLE image ADD COLUMN floor BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE image ADD COLUMN builtin VARCHAR(40);
CREATE UNIQUE INDEX image_builtin_idx ON image (session_id, builtin) WHERE builtin IS NOT NULL;
