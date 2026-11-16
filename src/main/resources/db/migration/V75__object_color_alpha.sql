-- Object colors may have an alpha byte, as #rrggbbaa.
ALTER TABLE map_object ALTER COLUMN color TYPE VARCHAR(9);
