-- The limits the superadmins changed (see LimitSettings): one row, whose JSON holds only those that differ from the
-- app's own, by their keys, such as {"tokensPerMap": 200}.
CREATE TABLE server_limits (
    id         INT PRIMARY KEY CHECK (id = 1),
    changed    TEXT NOT NULL DEFAULT '{}'
);

INSERT INTO server_limits (id) VALUES (1);
