-- Hit points per campaign: whether they are tracked, the default Total HP, and the hit locations (RuneQuest style,
-- each with its d20 roll range and default HP). Only the settings for now; PCs and NPCs get their own HP later.
ALTER TABLE game_session ADD COLUMN hit_points_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE game_session ADD COLUMN total_hp INT NOT NULL DEFAULT 12;

CREATE TABLE hit_location
(
    id         UUID PRIMARY KEY,
    session_id UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name       VARCHAR(40) NOT NULL,
    roll_from  INT         NOT NULL,
    roll_to    INT         NOT NULL,
    default_hp INT         NOT NULL,
    sort_order INT         NOT NULL
);
CREATE INDEX hit_location_session ON hit_location (session_id);

INSERT INTO hit_location (id, session_id, name, roll_from, roll_to, default_hp, sort_order)
SELECT gen_random_uuid(), s.id, d.name, d.roll_from, d.roll_to, d.default_hp, d.sort_order
FROM game_session s
         CROSS JOIN (VALUES ('Head', 19, 20, 4, 0),
                            ('Chest', 12, 12, 5, 1),
                            ('Abdomen', 9, 11, 4, 2),
                            ('Right arm', 13, 15, 3, 3),
                            ('Left arm', 16, 18, 3, 4),
                            ('Right leg', 1, 4, 4, 5),
                            ('Left leg', 5, 8, 4, 6)) AS d (name, roll_from, roll_to, default_hp, sort_order);
