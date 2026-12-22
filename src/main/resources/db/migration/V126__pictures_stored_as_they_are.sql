-- Pictures are read a piece at a time as they are sent (PicturePieces). Postgres finds a piece at once in bytes stored
-- as they are, but unpacks compressed ones from their start for every piece. Picture files are compressed already, so
-- storing them as they are costs next to no space.
ALTER TABLE image_data ALTER COLUMN data SET STORAGE EXTERNAL;
ALTER TABLE library_image ALTER COLUMN data SET STORAGE EXTERNAL;

-- The setting is for what is stored from now on: the few pictures Postgres did compress are stored anew. Joined with
-- nothing, since a value set to itself would be kept as it was stored.
UPDATE image_data SET data = data || ''::bytea WHERE pg_column_compression(data) IS NOT NULL;
UPDATE library_image SET data = data || ''::bytea WHERE pg_column_compression(data) IS NOT NULL;
