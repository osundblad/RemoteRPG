-- Where a map puts new PCs, new NPCs and new objects: a rectangle each, in board pixels. Null (all four columns) is the
-- default area, worked out from the board's size, so it follows the board when that grows or shrinks.
ALTER TABLE game_map
    ADD COLUMN pc_area_x INT,
    ADD COLUMN pc_area_y INT,
    ADD COLUMN pc_area_width INT,
    ADD COLUMN pc_area_height INT,
    ADD COLUMN npc_area_x INT,
    ADD COLUMN npc_area_y INT,
    ADD COLUMN npc_area_width INT,
    ADD COLUMN npc_area_height INT,
    ADD COLUMN object_area_x INT,
    ADD COLUMN object_area_y INT,
    ADD COLUMN object_area_width INT,
    ADD COLUMN object_area_height INT;
