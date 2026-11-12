-- The skill a weapon is used with, by the name of one of the sheet's skills (null: none).
ALTER TABLE campaign_gear ADD COLUMN skill VARCHAR(40);
ALTER TABLE character_gear ADD COLUMN skill VARCHAR(40);
