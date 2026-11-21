-- What a sheet keeps as JSON in one column (SheetData): everything that needs no index or foreign key, for now the
-- values of the campaign's sheet fields (such as a race). Null for every existing sheet, which has none.
ALTER TABLE character_sheet ADD COLUMN data TEXT;
