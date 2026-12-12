-- A library creature may roll a form of a table project instead of having a fixed sheet: each NPC added from it gets a
-- sheet of its own, the form filled in anew. The project is one the campaign links to (its rules' tablesProjectIds),
-- whoever owns it; the form is named as the project stores it, with its extension. Both null: a fixed sheet. No foreign
-- key: table projects are not play state, and a creature whose project or form is gone just fails to roll.
ALTER TABLE campaign_creature
    ADD COLUMN form_project_id UUID,
    ADD COLUMN form_name       VARCHAR(100);
