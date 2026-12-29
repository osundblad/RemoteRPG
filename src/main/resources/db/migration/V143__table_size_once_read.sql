-- How large a random table counts as for what may be read at once, worked out by the database whenever the table is
-- saved: a twelfth of the memory it takes once read, at the most, or the bytes of its text when that is more.
--
-- Read, an object takes at most about 150 bytes besides its texts, and a text about 140 besides its characters: 70 for
-- each quote around it. A result is kept in the parts its dollar signs divide it into (see ResultTemplate), which take
-- at most about 140 for each. Tables are stored without spaces, and a quote within a text has a backslash before it, so an
-- object begins with {" or is {}. TableMemoryTests measures it. A table still to be fixed (with a problem) is not read,
-- so it counts as its text.
ALTER TABLE generator_table ADD COLUMN size_once_read BIGINT NOT NULL GENERATED ALWAYS AS (
    CASE WHEN problem IS NOT NULL THEN octet_length(content)::bigint
    ELSE greatest(octet_length(content)::bigint, (
        octet_length(content)
        + 70::bigint * (octet_length(content) - octet_length(replace(content, '"', '')))
        + 140::bigint * (octet_length(content) - octet_length(replace(content, '$', '')))
        + 75::bigint * (octet_length(content) - octet_length(replace(content, '{"', '')))
        + 75::bigint * (octet_length(content) - octet_length(replace(content, '{}', '')))
    ) / 12) END
) STORED;
