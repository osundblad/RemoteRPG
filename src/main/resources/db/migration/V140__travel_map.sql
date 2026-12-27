-- What is on a travel map: a hex map the whole party moves over as one, its land painted by the GM. One row for each
-- game_map whose rules say it is one (kind TRAVEL), as fog_state has one: the hexes row by row in byte arrays, a byte
-- for each hex (terrain, vegetation, lines), two (altitude) or a bit (explored). See domain/TravelMap for the values.
-- party_hex is the number of the hex the party is in, null until the GM places it; party_image_id is a picture of the
-- campaign's (kept without a foreign key, as every use of a picture is).
CREATE TABLE travel_map (
    map_id         UUID PRIMARY KEY REFERENCES game_map (id) ON DELETE CASCADE,
    columns        INTEGER     NOT NULL,
    rows           INTEGER     NOT NULL,
    terrain        BYTEA       NOT NULL,
    vegetation     BYTEA       NOT NULL,
    altitude       BYTEA       NOT NULL,
    lines          BYTEA       NOT NULL,
    explored       BYTEA       NOT NULL,
    party_hex      INTEGER,
    party_name     VARCHAR(60) NOT NULL,
    party_image_id UUID
);

-- A place on a travel map, one at most in each hex: a town, a cave. Players know it once its hex is explored, unless it
-- is hidden; gm_text is never theirs. local_map_id is the map of the place itself, if the campaign has one.
CREATE TABLE travel_site (
    id           UUID PRIMARY KEY,
    session_id   UUID         NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    map_id       UUID         NOT NULL REFERENCES game_map (id) ON DELETE CASCADE,
    hex          INTEGER      NOT NULL,
    type         VARCHAR(20)  NOT NULL,
    name         VARCHAR(100) NOT NULL,
    player_text  TEXT         NOT NULL,
    gm_text      TEXT         NOT NULL,
    hidden       BOOLEAN      NOT NULL,
    local_map_id UUID REFERENCES game_map (id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ  NOT NULL
);

CREATE INDEX travel_site_session_idx ON travel_site (session_id);
CREATE INDEX travel_site_map_idx ON travel_site (map_id);
CREATE INDEX travel_site_local_map_idx ON travel_site (local_map_id);
