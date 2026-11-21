-- How a campaign's character sheets are laid out, as JSON (see SheetLayoutNode): the full sheet's, and the Sheet
-- panel's. Null is the default layout for the full sheet, and the full sheet's layout for the panel, as for every
-- existing campaign.
ALTER TABLE game_session ADD COLUMN sheet_layout TEXT;
ALTER TABLE game_session ADD COLUMN sheet_panel_layout TEXT;
