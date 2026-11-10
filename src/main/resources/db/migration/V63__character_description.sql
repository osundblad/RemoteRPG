-- The description belongs to the character, shared by its tokens on every map, instead of to each token. A character
-- with a description gets a sheet for it, and keeps the description of its oldest token that has one.
ALTER TABLE character_sheet ADD COLUMN description VARCHAR(2000) NOT NULL DEFAULT '';

INSERT INTO character_sheet (character_id, session_id)
SELECT DISTINCT t.character_id, t.session_id
FROM token t
WHERE t.description <> ''
  AND NOT EXISTS (SELECT 1 FROM character_sheet cs WHERE cs.character_id = t.character_id);

UPDATE character_sheet cs
SET description = (SELECT t.description
                   FROM token t
                   WHERE t.character_id = cs.character_id
                     AND t.description <> ''
                   ORDER BY t.created_at
                   LIMIT 1)
WHERE EXISTS (SELECT 1 FROM token t WHERE t.character_id = cs.character_id AND t.description <> '');

ALTER TABLE token DROP COLUMN description;
