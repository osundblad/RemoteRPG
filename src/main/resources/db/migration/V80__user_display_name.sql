-- The name a user is shown by (see AccessControl.md): unique ignoring case, changed by the user or an admin. Existing
-- users get their name, else the part of their email before @, else "Player"; a repeated one gets " 2", " 3"...
ALTER TABLE app_user ADD COLUMN display_name VARCHAR(50);

UPDATE app_user
SET display_name = LEFT(COALESCE(NULLIF(TRIM(name), ''), NULLIF(SPLIT_PART(email, '@', 1), ''), 'Player'), 50);

WITH ranked AS (
    SELECT id, display_name,
           ROW_NUMBER() OVER (PARTITION BY LOWER(display_name) ORDER BY created_at, id) AS n
    FROM app_user)
UPDATE app_user u
SET display_name = LEFT(r.display_name, 50 - LENGTH(' ' || r.n)) || ' ' || r.n
FROM ranked r
WHERE u.id = r.id AND r.n > 1;

ALTER TABLE app_user ALTER COLUMN display_name SET NOT NULL;
CREATE UNIQUE INDEX app_user_display_name ON app_user (LOWER(display_name));
