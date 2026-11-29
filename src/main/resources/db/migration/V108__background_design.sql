-- A map's background design: what the background generator made its picture from (the ground, and the roads, rivers,
-- lakes, areas and boundaries drawn on it), kept so its GM can open it again. The design is the generator page's own
-- JSON, which the page checks as it reads it; image_id is the picture last made from it (no foreign key, as the maps'
-- own pictures have none). Gone with its map. The foreign key is checked at commit, so a design can be kept for a map
-- added in the same transaction (a campaign archive or map file brought in), whose row is written as it commits.
CREATE TABLE background_design
(
    map_id     UUID PRIMARY KEY REFERENCES game_map (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    image_id   UUID,
    design     TEXT        NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);
