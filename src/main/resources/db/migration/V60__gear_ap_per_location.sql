-- New campaigns show modified stats as "16 ▼ 12".
ALTER TABLE game_session ALTER COLUMN stat_modifier_style SET DEFAULT 'CHEVRON';

-- Gear has armor points per hit location: {"ap": 5, "locations": [3, 5]} becomes
-- {"armor": [{"location": 3, "ap": 5}, {"location": 5, "ap": 5}]}, and without locations {"location": null, ...}
-- (every location).
UPDATE campaign_gear
SET effects = ((effects::jsonb - 'ap' - 'locations') || jsonb_build_object('armor',
    CASE
        WHEN coalesce((effects::jsonb ->> 'ap')::int, 0) = 0 THEN '[]'::jsonb
        WHEN jsonb_array_length(coalesce(effects::jsonb -> 'locations', '[]'::jsonb)) = 0
            THEN jsonb_build_array(jsonb_build_object('location', null, 'ap', (effects::jsonb ->> 'ap')::int))
        ELSE (SELECT jsonb_agg(jsonb_build_object('location', l.value, 'ap', (effects::jsonb ->> 'ap')::int))
              FROM jsonb_array_elements(effects::jsonb -> 'locations') AS l(value))
    END))::text
WHERE effects::jsonb ? 'ap';

UPDATE character_gear
SET effects = ((effects::jsonb - 'ap' - 'locations') || jsonb_build_object('armor',
    CASE
        WHEN coalesce((effects::jsonb ->> 'ap')::int, 0) = 0 THEN '[]'::jsonb
        WHEN jsonb_array_length(coalesce(effects::jsonb -> 'locations', '[]'::jsonb)) = 0
            THEN jsonb_build_array(jsonb_build_object('location', null, 'ap', (effects::jsonb ->> 'ap')::int))
        ELSE (SELECT jsonb_agg(jsonb_build_object('location', l.value, 'ap', (effects::jsonb ->> 'ap')::int))
              FROM jsonb_array_elements(effects::jsonb -> 'locations') AS l(value))
    END))::text
WHERE effects::jsonb ? 'ap';
