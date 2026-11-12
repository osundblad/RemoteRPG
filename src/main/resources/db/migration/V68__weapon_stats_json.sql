-- A weapon's damage, skill and durability as one JSON value (null: not a weapon), so new weapon attributes need no
-- new columns.
ALTER TABLE campaign_gear ADD COLUMN weapon_stats TEXT;
UPDATE campaign_gear
SET weapon_stats = jsonb_strip_nulls(jsonb_build_object(
        'damage', damage, 'skill', skill, 'durabilityMax', durability_max))::text
WHERE weapon;
ALTER TABLE campaign_gear DROP COLUMN weapon, DROP COLUMN damage, DROP COLUMN durability_max, DROP COLUMN skill;

ALTER TABLE character_gear ADD COLUMN weapon_stats TEXT;
UPDATE character_gear
SET weapon_stats = jsonb_strip_nulls(jsonb_build_object(
        'damage', damage, 'skill', skill, 'durabilityMax', durability_max, 'durability', durability))::text
WHERE weapon;
ALTER TABLE character_gear DROP COLUMN weapon, DROP COLUMN damage, DROP COLUMN durability, DROP COLUMN durability_max,
    DROP COLUMN skill;

ALTER TABLE token_weapon ADD COLUMN stats TEXT NOT NULL DEFAULT '{}';
UPDATE token_weapon
SET stats = jsonb_strip_nulls(jsonb_build_object(
        'damage', damage, 'durabilityMax', durability_max, 'durability', durability))::text;
ALTER TABLE token_weapon ALTER COLUMN stats DROP DEFAULT;
ALTER TABLE token_weapon DROP COLUMN damage, DROP COLUMN durability, DROP COLUMN durability_max;
