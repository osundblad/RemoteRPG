-- Weapons: gear with damage and durability, which wears down on a sheet (durability, from 0 to durability_max).
ALTER TABLE campaign_gear ADD COLUMN weapon BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE campaign_gear ADD COLUMN damage VARCHAR(40);
ALTER TABLE campaign_gear ADD COLUMN durability_max INT;

ALTER TABLE character_gear ADD COLUMN weapon BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE character_gear ADD COLUMN damage VARCHAR(40);
ALTER TABLE character_gear ADD COLUMN durability INT;
ALTER TABLE character_gear ADD COLUMN durability_max INT;

-- The weapons a token's character has on, copied from the sheet for everybody who sees the token.
CREATE TABLE token_weapon
(
    token_id       UUID        NOT NULL REFERENCES token (id) ON DELETE CASCADE,
    sort_order     INT         NOT NULL,
    name           VARCHAR(40) NOT NULL,
    damage         VARCHAR(40),
    durability     INT,
    durability_max INT,
    PRIMARY KEY (token_id, sort_order)
);
