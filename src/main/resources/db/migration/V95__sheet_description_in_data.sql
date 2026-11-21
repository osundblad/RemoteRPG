-- A sheet's description moves into its JSON data (SheetData.description); an empty one is not written, so a sheet
-- with nothing else keeps null. Tokens read it from the server's cache of the campaign's tokens instead of from this
-- column in every token query.
UPDATE character_sheet
SET data = jsonb_set(coalesce(data, '{}')::jsonb, '{description}', to_jsonb(description))::text
WHERE description <> '';
ALTER TABLE character_sheet DROP COLUMN description;
