-- The fight on a map (Combat, as JSON: who acts when, and whose turn it is), null while there is none.
ALTER TABLE game_map ADD COLUMN combat TEXT;
