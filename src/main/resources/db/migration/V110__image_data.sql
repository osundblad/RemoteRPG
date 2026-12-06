-- The bytes of a campaign's pictures, each kept once however many of its pictures show them: an image row is a picture
-- (its name, folder and type, and the id everything that shows it refers to), image_data what it shows. The same file
-- uploaded again, under its name or another, is one row here. sha256 finds the bytes of an upload the campaign has
-- already; size is the bytes' length, so a list of pictures shows it without reading them. Bytes go with the last
-- picture that shows them. No foreign key to game_session, as image has none: a campaign's are deleted with it.
CREATE TABLE image_data (
    id         UUID PRIMARY KEY,
    session_id UUID        NOT NULL,
    sha256     BYTEA       NOT NULL,
    size       INTEGER     NOT NULL,
    data       BYTEA       NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT image_data_content_unique UNIQUE (session_id, sha256)
);

-- Each picture's bytes hashed once, then one row for each campaign's distinct bytes, made when they first came.
ALTER TABLE image ADD COLUMN sha BYTEA;
UPDATE image SET sha = sha256(data);

INSERT INTO image_data (id, session_id, sha256, size, data, created_at)
SELECT DISTINCT ON (session_id, sha) gen_random_uuid(), session_id, sha, octet_length(data), data, created_at
FROM image
ORDER BY session_id, sha, created_at;

ALTER TABLE image ADD COLUMN data_id UUID;
UPDATE image i SET data_id = d.id FROM image_data d WHERE d.session_id = i.session_id AND d.sha256 = i.sha;

ALTER TABLE image ALTER COLUMN data_id SET NOT NULL;
ALTER TABLE image ADD CONSTRAINT image_data_fk FOREIGN KEY (data_id) REFERENCES image_data (id);
ALTER TABLE image DROP COLUMN data;
ALTER TABLE image DROP COLUMN sha;
CREATE INDEX image_data_idx ON image (data_id);
