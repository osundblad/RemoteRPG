-- The notice the admins put at the top of the home page for everybody (see SiteNotice): one row, its text empty while
-- there is none.
CREATE TABLE site_notice (
    id         INT PRIMARY KEY CHECK (id = 1),
    text       VARCHAR(500)             NOT NULL DEFAULT '',
    updated_at TIMESTAMP WITH TIME ZONE
);

INSERT INTO site_notice (id) VALUES (1);
