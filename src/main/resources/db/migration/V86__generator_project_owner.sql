-- Table projects belonged to their owner's email ("user:<id>" for someone with none), so a user who signed in with a
-- provider that gave another verified email lost them. They now belong to the user, as "user:<id>", whatever their
-- email; "local" stays the one owner of open hosting. An email no user has now stays as it is, owned by nobody who can
-- sign in (as before); so does a project whose user has one of the same name already.
UPDATE generator_project p
SET owner_email = 'user:' || u.id
FROM (SELECT DISTINCT ON (lower(email)) id, lower(email) AS email
      FROM app_user
      WHERE email IS NOT NULL
      ORDER BY lower(email), last_signed_in_at DESC NULLS LAST) u
WHERE lower(p.owner_email) = u.email
  AND NOT EXISTS (SELECT 1 FROM generator_project q WHERE q.owner_email = 'user:' || u.id AND q.name = p.name);

ALTER TABLE generator_project RENAME COLUMN owner_email TO owner;
