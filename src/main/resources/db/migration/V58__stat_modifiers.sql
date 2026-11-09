-- A temporary change of a stat on a sheet (e.g. -4 while poisoned), on top of its value.
ALTER TABLE character_stat ADD COLUMN modifier INT NOT NULL DEFAULT 0;
-- How a modified stat is shown: DELTA "12 (-4)", STRUCK "16 12" with 16 struck through, CHEVRON "16 ▼ 12".
ALTER TABLE game_session ADD COLUMN stat_modifier_style VARCHAR(16) NOT NULL DEFAULT 'DELTA';
