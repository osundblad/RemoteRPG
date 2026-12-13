-- The creature library: NPCs the GM keeps to add to maps again (an orc, a cultist), each a form text in the
-- random-table generator's form syntax (a sheet file where any value may be rolled, as dice or on a table of the
-- campaign's linked table projects), filled in anew for each NPC added; one without roll tags gives the same NPC each
-- time. The columns hold the token's look (size in squares, color, picture) and a description, null for the one each
-- filled-in form gives. source_project_id and source_form say which table project's form a creature was copied from,
-- its name with the extension: for showing only, so no foreign key (the project may be gone). Only the GM sees it.
-- Tokens made from one get what its form filled in, which they keep when the library changes.
CREATE TABLE campaign_creature (
    id                UUID PRIMARY KEY,
    session_id        UUID             NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name              VARCHAR(40)      NOT NULL,
    form              TEXT             NOT NULL,
    description       TEXT,
    size              DOUBLE PRECISION NOT NULL DEFAULT 1,
    color             VARCHAR(9)       NOT NULL,
    image_id          UUID,
    source_project_id UUID,
    source_form       VARCHAR(100)
);
-- A campaign's creatures are read together, when the store loads the campaign.
CREATE INDEX campaign_creature_session_idx ON campaign_creature (session_id);
