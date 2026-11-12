-- A sheet's skills as one JSON list on the sheet, in order, so new skill attributes need no new columns.
ALTER TABLE character_sheet ADD COLUMN skills TEXT NOT NULL DEFAULT '[]';
UPDATE character_sheet s
SET skills = coalesce((SELECT jsonb_agg(jsonb_build_object('name', k.name, 'value', k.value,
                                                           'experience', k.experience,
                                                           'heldExperience', k.held_experience)
                                        ORDER BY k.sort_order)
                       FROM character_skill k
                       WHERE k.character_id = s.character_id), '[]'::jsonb)::text;
ALTER TABLE character_sheet ALTER COLUMN skills DROP DEFAULT;
DROP TABLE character_skill;
