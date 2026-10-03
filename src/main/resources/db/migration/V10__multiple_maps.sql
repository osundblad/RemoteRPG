-- A campaign has several maps. Everything on the board (tokens, drawings, walls, fog) now belongs to one map.
CREATE TABLE game_map (
    id                   UUID PRIMARY KEY,
    session_id           UUID         NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name                 VARCHAR(50)  NOT NULL,
    map_image_id         UUID,
    world_width          INT          NOT NULL DEFAULT 2100,
    world_height         INT          NOT NULL DEFAULT 1400,
    fog_enabled          BOOLEAN      NOT NULL DEFAULT FALSE,
    auto_recalculate_fog BOOLEAN      NOT NULL DEFAULT FALSE,
    -- Players only get to know about maps the GM has revealed.
    revealed             BOOLEAN      NOT NULL DEFAULT FALSE,
    sort_order           INT          NOT NULL,
    created_at           TIMESTAMPTZ  NOT NULL
);
CREATE INDEX game_map_session_idx ON game_map (session_id, sort_order);

-- Every existing campaign gets one map holding what it had, already revealed so players keep seeing it.
INSERT INTO game_map (id, session_id, name, map_image_id, world_width, world_height, fog_enabled,
                      auto_recalculate_fog, revealed, sort_order, created_at)
SELECT gen_random_uuid(), id, 'Map 1', map_image_id, world_width, world_height, fog_enabled,
       auto_recalculate_fog, TRUE, 0, created_at
FROM game_session;

ALTER TABLE token ADD COLUMN map_id UUID REFERENCES game_map (id) ON DELETE CASCADE;
UPDATE token t SET map_id = (SELECT m.id FROM game_map m WHERE m.session_id = t.session_id);
ALTER TABLE token ALTER COLUMN map_id SET NOT NULL;
CREATE INDEX token_map_idx ON token (map_id);

ALTER TABLE stroke ADD COLUMN map_id UUID REFERENCES game_map (id) ON DELETE CASCADE;
UPDATE stroke s SET map_id = (SELECT m.id FROM game_map m WHERE m.session_id = s.session_id);
ALTER TABLE stroke ALTER COLUMN map_id SET NOT NULL;
CREATE INDEX stroke_map_idx ON stroke (map_id, created_at);

ALTER TABLE wall ADD COLUMN map_id UUID REFERENCES game_map (id) ON DELETE CASCADE;
UPDATE wall w SET map_id = (SELECT m.id FROM game_map m WHERE m.session_id = w.session_id);
ALTER TABLE wall ALTER COLUMN map_id SET NOT NULL;
CREATE INDEX wall_map_idx ON wall (map_id);

-- The fog bitmaps are per map. Dropping session_id also drops the old primary key.
ALTER TABLE fog_state ADD COLUMN map_id UUID;
UPDATE fog_state f SET map_id = (SELECT m.id FROM game_map m WHERE m.session_id = f.session_id);
ALTER TABLE fog_state DROP COLUMN session_id;
ALTER TABLE fog_state ALTER COLUMN map_id SET NOT NULL;
ALTER TABLE fog_state ADD PRIMARY KEY (map_id);
ALTER TABLE fog_state ADD FOREIGN KEY (map_id) REFERENCES game_map (id) ON DELETE CASCADE;

ALTER TABLE game_session DROP COLUMN map_image_id;
ALTER TABLE game_session DROP COLUMN world_width;
ALTER TABLE game_session DROP COLUMN world_height;
ALTER TABLE game_session DROP COLUMN fog_enabled;
ALTER TABLE game_session DROP COLUMN auto_recalculate_fog;
