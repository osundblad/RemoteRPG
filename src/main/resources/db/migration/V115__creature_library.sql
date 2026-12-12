-- The creature library: NPCs the GM keeps to add to maps again (an orc, a cultist), each a sheet as a sheet file
-- gives it (SheetInput as JSON, its description included) and the token's look: size in squares, color and picture.
-- Only the GM sees it. Tokens made from one get copies, which they keep when the library changes.
CREATE TABLE campaign_creature (
    id         UUID PRIMARY KEY,
    session_id UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name       VARCHAR(40)      NOT NULL,
    sheet      TEXT             NOT NULL,
    size       DOUBLE PRECISION NOT NULL DEFAULT 1,
    color      VARCHAR(9)       NOT NULL,
    image_id   UUID
);
CREATE INDEX campaign_creature_session_idx ON campaign_creature (session_id);
