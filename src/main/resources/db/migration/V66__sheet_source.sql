-- The sheet file last put on a sheet (JSON), for matching it to the campaign's stats and hit locations again when
-- they change.
ALTER TABLE character_sheet ADD COLUMN source TEXT;
