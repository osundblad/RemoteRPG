-- A sheet's skills move into its JSON data (SheetData.skills) as the list they were, objects and order unchanged; a
-- sheet without skills keeps its data as it was (null when it has no field values either).
UPDATE character_sheet
SET data = jsonb_set(coalesce(data, '{}')::jsonb, '{skills}', skills::jsonb)::text
WHERE skills::jsonb <> '[]'::jsonb;
ALTER TABLE character_sheet DROP COLUMN skills;
