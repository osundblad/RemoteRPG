-- Dyson hatching in the rock outside a map's walls, which the GM turns on per map, and the color it is drawn in (null:
-- in the colors of the walls it lies along).
ALTER TABLE game_map ADD COLUMN hatching BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE game_map ADD COLUMN hatching_color VARCHAR(7);
