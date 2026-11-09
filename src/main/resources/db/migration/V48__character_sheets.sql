-- The campaign's stats (STR, AGI, ...), like its states; and a sheet per PC/NPC character: stat and skill values, and
-- max and current HP, in total and per hit location. Copies of a character on other maps share its sheet.
CREATE TABLE campaign_stat
(
    id           UUID PRIMARY KEY,
    session_id   UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name         VARCHAR(40) NOT NULL,
    abbreviation VARCHAR(8)  NOT NULL,
    sort_order   INT         NOT NULL
);
CREATE INDEX campaign_stat_session ON campaign_stat (session_id);

INSERT INTO campaign_stat (id, session_id, name, abbreviation, sort_order)
SELECT gen_random_uuid(), s.id, d.name, d.abbreviation, d.sort_order
FROM game_session s
         CROSS JOIN (VALUES ('Strength', 'STR', 0),
                            ('Agility', 'AGI', 1),
                            ('Constitution', 'CON', 2),
                            ('Size', 'SIZ', 3),
                            ('Intelligence', 'INT', 4),
                            ('Power', 'POW', 5),
                            ('Charisma', 'CHA', 6)) AS d (name, abbreviation, sort_order);

CREATE TABLE character_sheet
(
    character_id     UUID PRIMARY KEY,
    session_id       UUID NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    total_hp_max     INT,
    total_hp_current INT
);
CREATE INDEX character_sheet_session ON character_sheet (session_id);

CREATE TABLE character_stat
(
    character_id UUID NOT NULL REFERENCES character_sheet (character_id) ON DELETE CASCADE,
    stat_id      UUID NOT NULL REFERENCES campaign_stat (id) ON DELETE CASCADE,
    value        INT  NOT NULL,
    PRIMARY KEY (character_id, stat_id)
);

CREATE TABLE character_skill
(
    character_id UUID        NOT NULL REFERENCES character_sheet (character_id) ON DELETE CASCADE,
    sort_order   INT         NOT NULL,
    name         VARCHAR(40) NOT NULL,
    value        INT         NOT NULL,
    PRIMARY KEY (character_id, sort_order)
);

CREATE TABLE character_location_hp
(
    character_id UUID NOT NULL REFERENCES character_sheet (character_id) ON DELETE CASCADE,
    location_id  UUID NOT NULL REFERENCES hit_location (id) ON DELETE CASCADE,
    max_hp       INT  NOT NULL,
    current_hp   INT  NOT NULL,
    PRIMARY KEY (character_id, location_id)
);

-- What everybody may know of a token's sheet: which locations (or Total HP) are hurt, kept on every copy of the
-- character so it travels with the token through the fog of war.
CREATE TABLE token_wound
(
    token_id   UUID        NOT NULL REFERENCES token (id) ON DELETE CASCADE,
    sort_order INT         NOT NULL,
    name       VARCHAR(40) NOT NULL,
    current_hp INT         NOT NULL,
    max_hp     INT         NOT NULL,
    PRIMARY KEY (token_id, sort_order)
);
