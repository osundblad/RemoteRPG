-- Armor points: on when the campaign tracks them (with hit points). A sheet has base AP, for Total HP and per hit
-- location, that its gear adds to.
ALTER TABLE game_session ADD COLUMN armor_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE character_sheet ADD COLUMN total_ap INT NOT NULL DEFAULT 0;
ALTER TABLE character_location_hp ADD COLUMN ap INT NOT NULL DEFAULT 0;

-- Gear (armor, items, effects): the campaign's library to copy from, and the gear on each sheet, which is on or off.
-- What a piece of gear changes (AP, at which hit locations, stats and skills) is kept as JSON.
CREATE TABLE campaign_gear
(
    id         UUID PRIMARY KEY,
    session_id UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name       VARCHAR(40) NOT NULL,
    effects    TEXT        NOT NULL,
    sort_order INT         NOT NULL
);
CREATE INDEX campaign_gear_session ON campaign_gear (session_id);

CREATE TABLE character_gear
(
    character_id UUID        NOT NULL REFERENCES character_sheet (character_id) ON DELETE CASCADE,
    sort_order   INT         NOT NULL,
    id           UUID        NOT NULL,
    name         VARCHAR(40) NOT NULL,
    active       BOOLEAN     NOT NULL,
    effects      TEXT        NOT NULL,
    PRIMARY KEY (character_id, sort_order)
);
