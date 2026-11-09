-- The campaign's list of skills, with named groups between them: every sheet file lists these skills, a group as a
-- comment above its skills. Sheets keep their skill values by name; the list is only what they are offered.
CREATE TABLE campaign_skill
(
    id         UUID PRIMARY KEY,
    session_id UUID        NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name       VARCHAR(40) NOT NULL,
    is_group   BOOLEAN     NOT NULL,
    sort_order INT         NOT NULL
);
CREATE INDEX campaign_skill_session ON campaign_skill (session_id);
