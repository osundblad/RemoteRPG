-- How thick a wall is drawn: THIN (5 pixels, as every wall was until now), MEDIUM or THICK (the campaign's widths).
ALTER TABLE wall ADD COLUMN thickness VARCHAR(10) NOT NULL DEFAULT 'THIN';
