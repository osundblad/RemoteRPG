-- The notices the admins put at the top of the home page for everybody (see SiteNotices): several, each with a level.
-- The one notice there was before becomes a warning, which looks as it did.
CREATE TABLE home_notice (
    id           UUID PRIMARY KEY,
    level        VARCHAR(16)              NOT NULL CHECK (level IN ('CRITICAL', 'WARNING', 'INFO')),
    text         VARCHAR(500)             NOT NULL,
    put_up_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    take_down_at TIMESTAMP WITH TIME ZONE
);

INSERT INTO home_notice (id, level, text, put_up_at)
SELECT gen_random_uuid(), 'WARNING', text, COALESCE(updated_at, now())
FROM site_notice
WHERE text <> '';

DROP TABLE site_notice;
