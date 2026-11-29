-- A map's GM options as one JSON value, as the campaign's are (V70), so new options need no new columns; options
-- missing from it get their defaults in the application. A placement area is an object, or null for the default area
-- (as before, when any of its four columns was null). What is not an option stays a column: the keys and index (id,
-- session_id, sort_order), the name, picture, size and origin, whether the players know the map, when it was made, its
-- turn and its fight.
ALTER TABLE game_map ADD COLUMN rules TEXT NOT NULL DEFAULT '{}';
UPDATE game_map
SET rules = jsonb_build_object(
        'showGrid', show_grid,
        'imageScale', image_scale,
        'imageOffsetX', image_offset_x,
        'imageOffsetY', image_offset_y,
        'gridOpacity', grid_opacity,
        'gridColor', grid_color,
        'backgroundColor', background_color,
        'fogEnabled', fog_enabled,
        'autoRecalculateFog', auto_recalculate_fog,
        'defaultVisionRadius', default_vision_radius,
        'turnsEnabled', turns_enabled,
        'statesEnabled', states_enabled,
        'stateTurnsGmOnly', state_turns_gm_only,
        'pcArea', CASE
                      WHEN pc_area_x IS NULL OR pc_area_y IS NULL OR pc_area_width IS NULL OR pc_area_height IS NULL
                          THEN NULL
                      ELSE jsonb_build_object('x', pc_area_x, 'y', pc_area_y, 'width', pc_area_width,
                                              'height', pc_area_height) END,
        'npcArea', CASE
                       WHEN npc_area_x IS NULL OR npc_area_y IS NULL OR npc_area_width IS NULL
                           OR npc_area_height IS NULL THEN NULL
                       ELSE jsonb_build_object('x', npc_area_x, 'y', npc_area_y, 'width', npc_area_width,
                                               'height', npc_area_height) END,
        'objectArea', CASE
                          WHEN object_area_x IS NULL OR object_area_y IS NULL OR object_area_width IS NULL
                              OR object_area_height IS NULL THEN NULL
                          ELSE jsonb_build_object('x', object_area_x, 'y', object_area_y, 'width', object_area_width,
                                                  'height', object_area_height) END,
        'dark', dark,
        'ambientLight', ambient_light,
        'ambientSight', ambient_sight,
        'bakedLighting', baked_lighting,
        'hatching', hatching,
        'hatchingColor', hatching_color)::text;
ALTER TABLE game_map ALTER COLUMN rules DROP DEFAULT;
ALTER TABLE game_map
    DROP COLUMN show_grid,
    DROP COLUMN image_scale,
    DROP COLUMN image_offset_x,
    DROP COLUMN image_offset_y,
    DROP COLUMN grid_opacity,
    DROP COLUMN grid_color,
    DROP COLUMN background_color,
    DROP COLUMN fog_enabled,
    DROP COLUMN auto_recalculate_fog,
    DROP COLUMN default_vision_radius,
    DROP COLUMN turns_enabled,
    DROP COLUMN states_enabled,
    DROP COLUMN state_turns_gm_only,
    DROP COLUMN pc_area_x,
    DROP COLUMN pc_area_y,
    DROP COLUMN pc_area_width,
    DROP COLUMN pc_area_height,
    DROP COLUMN npc_area_x,
    DROP COLUMN npc_area_y,
    DROP COLUMN npc_area_width,
    DROP COLUMN npc_area_height,
    DROP COLUMN object_area_x,
    DROP COLUMN object_area_y,
    DROP COLUMN object_area_width,
    DROP COLUMN object_area_height,
    DROP COLUMN dark,
    DROP COLUMN ambient_light,
    DROP COLUMN ambient_sight,
    DROP COLUMN baked_lighting,
    DROP COLUMN hatching,
    DROP COLUMN hatching_color;
