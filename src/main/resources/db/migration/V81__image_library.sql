-- The server-wide image library: pictures admins upload and label, which anyone signed in can browse and a GM can
-- use in a campaign (a copy is made in the campaign's own images the first time). Labels are rows of their own, so
-- renaming one changes nothing else.
CREATE TABLE library_image (
    id UUID PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    content_type VARCHAR(50) NOT NULL,
    data BYTEA NOT NULL,
    width INT,
    height INT,
    uploaded_by UUID REFERENCES app_user (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX library_image_created ON library_image (created_at DESC);

CREATE TABLE library_label (
    id UUID PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX library_label_name ON library_label (lower(name));

CREATE TABLE library_image_label (
    image_id UUID NOT NULL REFERENCES library_image (id) ON DELETE CASCADE,
    label_id UUID NOT NULL REFERENCES library_label (id) ON DELETE CASCADE,
    PRIMARY KEY (image_id, label_id)
);
CREATE INDEX library_image_label_label ON library_image_label (label_id);

-- A campaign's copy of a library image remembers where it came from, so using it again reuses the copy.
ALTER TABLE image ADD COLUMN library_image_id UUID REFERENCES library_image (id) ON DELETE SET NULL;
CREATE INDEX image_library_copy ON image (session_id, library_image_id);
