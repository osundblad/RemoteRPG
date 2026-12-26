-- What is on a travel map: a hex map the whole party moves over as one, its land painted by the GM. One row for each
-- game_map whose rules say it is one (kind TRAVEL), as fog_state has one: the hexes row by row in byte arrays, a byte
-- for each hex (terrain, vegetation, lines), two (altitude) or a bit (explored). See domain/TravelMap for the values.
CREATE TABLE travel_map (
    map_id     UUID PRIMARY KEY REFERENCES game_map (id) ON DELETE CASCADE,
    columns    INTEGER NOT NULL,
    rows       INTEGER NOT NULL,
    terrain    BYTEA   NOT NULL,
    vegetation BYTEA   NOT NULL,
    altitude   BYTEA   NOT NULL,
    lines      BYTEA   NOT NULL,
    explored   BYTEA   NOT NULL
);
