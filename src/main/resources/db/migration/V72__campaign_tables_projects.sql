-- Derived values can roll on the tables of several projects, in order: the one tables project a campaign had becomes
-- the only one of its list.
UPDATE game_session
SET rules = (CASE
                 WHEN rules::jsonb ->> 'tablesProjectId' IS NULL THEN rules::jsonb - 'tablesProjectId'
                 ELSE (rules::jsonb - 'tablesProjectId')
                     || jsonb_build_object('tablesProjectIds', jsonb_build_array(rules::jsonb -> 'tablesProjectId'))
    END)::text
WHERE rules::jsonb ? 'tablesProjectId';
