-- Random table projects for the GM's table generator, apart from campaigns. A project belongs to the Google email
-- that created it ('local' without the Google gate); a public one may be used and downloaded by every GM.
CREATE TABLE generator_project
(
    id          UUID PRIMARY KEY,
    owner_email VARCHAR(320) NOT NULL,
    owner_name  VARCHAR(100) NOT NULL,
    name        VARCHAR(100) NOT NULL,
    description TEXT         NOT NULL DEFAULT '',
    is_public   BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT generator_project_name_unique UNIQUE (owner_email, name)
);
CREATE INDEX generator_project_public ON generator_project (is_public);

-- A table is the JSON of the magic-item format ({name, entries, subTables}); its name is unique in the project.
CREATE TABLE generator_table
(
    id         UUID PRIMARY KEY,
    project_id UUID         NOT NULL REFERENCES generator_project (id) ON DELETE CASCADE,
    name       VARCHAR(100) NOT NULL,
    content    TEXT         NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT generator_table_name_unique UNIQUE (project_id, name)
);
