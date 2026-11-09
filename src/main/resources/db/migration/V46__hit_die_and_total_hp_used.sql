-- Hit locations carry no HP of their own in the settings; Total HP is switched on or off instead, and the die the
-- locations are rolled with is configurable.
ALTER TABLE game_session DROP COLUMN total_hp;
ALTER TABLE game_session ADD COLUMN total_hp_used BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE game_session ADD COLUMN hit_die INT NOT NULL DEFAULT 20;
ALTER TABLE hit_location DROP COLUMN default_hp;

-- Campaigns still on the first default set get the new one.
WITH untouched AS (SELECT session_id
                   FROM hit_location
                   GROUP BY session_id
                   HAVING count(*) = 7
                      AND bool_and((name, roll_from, roll_to, sort_order) IN
                                   (('Head', 19, 20, 0), ('Chest', 12, 12, 1), ('Abdomen', 9, 11, 2),
                                    ('Right arm', 13, 15, 3), ('Left arm', 16, 18, 4), ('Right leg', 1, 4, 5),
                                    ('Left leg', 5, 8, 6)))),
     removed AS (DELETE FROM hit_location WHERE session_id IN (SELECT session_id FROM untouched))
INSERT
INTO hit_location (id, session_id, name, roll_from, roll_to, sort_order)
SELECT gen_random_uuid(), u.session_id, d.name, d.roll_from, d.roll_to, d.sort_order
FROM untouched u
         CROSS JOIN (VALUES ('Right leg', 1, 3, 0),
                            ('Left leg', 4, 6, 1),
                            ('Abdomen', 7, 9, 2),
                            ('Chest', 10, 12, 3),
                            ('Right arm', 13, 16, 4),
                            ('Left arm', 17, 19, 5),
                            ('Head', 20, 20, 6)) AS d (name, roll_from, roll_to, sort_order);
