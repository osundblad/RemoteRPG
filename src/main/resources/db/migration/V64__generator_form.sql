-- A form is a text document (YAML, JSON, plain text...) of a table project whose table and expression tags are
-- filled in by rolling. Its name includes the extension, which tables never have, and is unique in the project.
CREATE TABLE generator_form
(
    id         UUID PRIMARY KEY,
    project_id UUID         NOT NULL REFERENCES generator_project (id) ON DELETE CASCADE,
    name       VARCHAR(100) NOT NULL,
    content    TEXT         NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT generator_form_name_unique UNIQUE (project_id, name)
);
