-- A token's states in the order they were set. They were read in the order the rows happened to be stored, which the
-- database need not keep; the states stored before keep that order, as numbered here.
ALTER TABLE token_state ADD COLUMN sort_order INTEGER;
UPDATE token_state s
SET sort_order = numbered.n
FROM (SELECT token_id, state_id, row_number() OVER (PARTITION BY token_id ORDER BY ctid) - 1 AS n
      FROM token_state) numbered
WHERE s.token_id = numbered.token_id
  AND s.state_id = numbered.state_id;
ALTER TABLE token_state ALTER COLUMN sort_order SET NOT NULL;
