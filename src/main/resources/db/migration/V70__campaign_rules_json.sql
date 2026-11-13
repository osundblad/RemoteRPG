-- The GM's campaign options as one JSON value, so new options need no new columns; options missing from it get their
-- defaults in the application.
ALTER TABLE game_session ADD COLUMN rules TEXT NOT NULL DEFAULT '{}';
UPDATE game_session
SET rules = jsonb_build_object(
        'playersMoveAnyPc', players_move_any_pc,
        'playersAddTokens', players_add_tokens,
        'playersDraw', players_draw,
        'doorThickness', door_thickness,
        'hitPointsEnabled', hit_points_enabled,
        'totalHpUsed', total_hp_used,
        'hitLocationsUsed', hit_locations_used,
        'locationsReduceTotal', locations_reduce_total,
        'armorEnabled', armor_enabled,
        'trackExperience', track_experience,
        'statModifierStyle', stat_modifier_style)::text;
ALTER TABLE game_session ALTER COLUMN rules DROP DEFAULT;
ALTER TABLE game_session
    DROP COLUMN players_move_any_pc,
    DROP COLUMN players_add_tokens,
    DROP COLUMN players_draw,
    DROP COLUMN door_thickness,
    DROP COLUMN hit_points_enabled,
    DROP COLUMN total_hp_used,
    DROP COLUMN hit_locations_used,
    DROP COLUMN locations_reduce_total,
    DROP COLUMN armor_enabled,
    DROP COLUMN track_experience,
    DROP COLUMN stat_modifier_style;
