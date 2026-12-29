-- The parties of a travel map: the players' PCs may split up, and the GM may have NPCs of note travel too (kind PLAYERS
-- or NPC; see domain/TravelParty). The first party, that of every PC not in another, has its map's id, so a map has one
-- always: it is the party there was. hex is the number of the hex the party is in, null until the GM places it; hidden
-- is for an NPC party the players do not know of; behind is how many seconds the party is behind the in-game time;
-- image_id is a picture of the campaign's (kept without a foreign key, as every use of a picture is).
CREATE TABLE travel_party (
    map_id     UUID        NOT NULL REFERENCES travel_map (map_id) ON DELETE CASCADE,
    id         UUID        NOT NULL,
    sort_order INTEGER     NOT NULL,
    kind       VARCHAR(10) NOT NULL,
    hex        INTEGER,
    name       VARCHAR(60) NOT NULL,
    image_id   UUID,
    hidden     BOOLEAN     NOT NULL,
    behind     BIGINT      NOT NULL,
    PRIMARY KEY (map_id, id)
);

INSERT INTO travel_party (map_id, id, sort_order, kind, hex, name, image_id, hidden, behind)
SELECT map_id, map_id, 0, 'PLAYERS', party_hex, party_name, party_image_id, FALSE, 0 FROM travel_map;

-- The PCs in the parties but the first, by character: in one party of a map at most.
CREATE TABLE travel_party_member (
    map_id       UUID    NOT NULL REFERENCES travel_map (map_id) ON DELETE CASCADE,
    party_id     UUID    NOT NULL,
    character_id UUID    NOT NULL,
    sort_order   INTEGER NOT NULL,
    PRIMARY KEY (map_id, character_id)
);

ALTER TABLE travel_map DROP COLUMN party_hex;
ALTER TABLE travel_map DROP COLUMN party_name;
ALTER TABLE travel_map DROP COLUMN party_image_id;
