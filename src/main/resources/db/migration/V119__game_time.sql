-- A campaign's in-game time, as JSON (see GameTime): whether the GM keeps it, what it is now, whether the players see
-- it, and how long rounds, turns and rests take. A column of its own, apart from the rules: it changes with play, and
-- calendars (week days, months) are to go here too. Null for a campaign that has said nothing about it.
ALTER TABLE game_session ADD COLUMN game_time TEXT;
