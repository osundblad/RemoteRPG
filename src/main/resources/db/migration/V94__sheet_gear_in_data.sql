-- A sheet's gear and weapons move into its JSON data (SheetData.gear) in their order, each piece built from its
-- columns as SheetGear has it: id, name, active, effects (already JSON) and weapon (JSON, null for gear that is no
-- weapon). A sheet without gear keeps its data as it was (null when it has nothing else either).
UPDATE character_sheet s
SET data = jsonb_set(coalesce(s.data, '{}')::jsonb, '{gear}', g.gear)::text
FROM (SELECT character_id,
             jsonb_agg(jsonb_build_object('id', id, 'name', name, 'active', active,
                                          'effects', effects::jsonb, 'weapon', weapon_stats::jsonb)
                       ORDER BY sort_order) AS gear
      FROM character_gear
      GROUP BY character_id) g
WHERE g.character_id = s.character_id;
DROP TABLE character_gear;
