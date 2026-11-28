-- How a wall's free ends are drawn: BUTT (flat at its end), ROUND (as every wall was until now) or SQUARE (flat, half
-- its width past its end).
ALTER TABLE wall ADD COLUMN cap VARCHAR(10) NOT NULL DEFAULT 'ROUND';
