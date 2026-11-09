-- A campaign may have several hit location tables (humanoid, four-legged animal, ...), each with its own die, hit
-- locations and figure of a body, with Total HP's box in it. A sheet uses one of them; none: the campaign's first.
-- Location numbers are unique in their table. Existing campaigns get their hit locations as a table called Humanoid.
CREATE TABLE hit_location_table
(
    id          UUID PRIMARY KEY,
    session_id  UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name        VARCHAR(40) NOT NULL,
    die         INT         NOT NULL,
    sort_order  INT         NOT NULL,
    total_box_x DOUBLE PRECISION,
    total_box_y DOUBLE PRECISION,
    total_box_w DOUBLE PRECISION,
    total_box_h DOUBLE PRECISION
);
CREATE INDEX hit_location_table_session ON hit_location_table (session_id);

INSERT INTO hit_location_table (id, session_id, name, die, sort_order, total_box_x, total_box_y, total_box_w,
                                total_box_h)
SELECT gen_random_uuid(), s.id, 'Humanoid', s.hit_die, 0, s.total_box_x, s.total_box_y, s.total_box_w, s.total_box_h
FROM game_session s;

ALTER TABLE hit_location ADD COLUMN table_id UUID REFERENCES hit_location_table (id) ON DELETE CASCADE;
UPDATE hit_location h
SET table_id = t.id
FROM hit_location_table t
WHERE t.session_id = h.session_id;
ALTER TABLE hit_location ALTER COLUMN table_id SET NOT NULL;
ALTER TABLE hit_location DROP CONSTRAINT hit_location_number_unique;
ALTER TABLE hit_location ADD CONSTRAINT hit_location_number_unique UNIQUE (table_id, location_number);

ALTER TABLE character_sheet ADD COLUMN hit_location_table_id UUID
    REFERENCES hit_location_table (id) ON DELETE SET NULL;

ALTER TABLE game_session DROP COLUMN hit_die;
ALTER TABLE game_session DROP COLUMN total_box_x;
ALTER TABLE game_session DROP COLUMN total_box_y;
ALTER TABLE game_session DROP COLUMN total_box_w;
ALTER TABLE game_session DROP COLUMN total_box_h;
