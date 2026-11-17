-- A table uploaded as it was, to be fixed in the Raw tab: why it cannot be used yet. Null for a usable table, whose
-- content is then the JSON of the table format; with a problem the content is the uploaded text.
ALTER TABLE generator_table ADD COLUMN problem TEXT;
