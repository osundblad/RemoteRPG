package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What rows are looked up or deleted by has an index, so it never takes a scan of the whole table, and what there may be
 * one of has a unique one.
 */
@ApplicationTest
class SchemaIndexTests {

    @Autowired
    JdbcTemplate jdbc;

    /** Deleting a row looks for the rows that point at it; without an index that scans their whole table. */
    @Test
    void everyForeignKeyHasAnIndex() {
        assertThat(jdbc.queryForList("""
                SELECT c.conrelid::regclass || '(' || a.attname || ')'
                FROM pg_constraint c
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
                WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1
                  AND NOT EXISTS (SELECT 1 FROM pg_index i
                                  WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])
                """, String.class)).isEmpty();
    }

    /** A sheet change finds the tokens of its character several times. */
    @Test
    void tokensAreFoundByTheirCharacter() {
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM pg_index i
                JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                WHERE i.indrelid = 'token'::regclass AND a.attname = 'character_id'
                """, Integer.class)).isPositive();
    }

    /**
     * What the database itself refuses a second one of, whoever asks at the same time: a display name that shows the
     * same, a way to sign in, an invitation code, a rejoin key, a calendar address, a user's place in a campaign. A
     * migration that changes one changes it here.
     */
    @Test
    void whatThereMayBeOneOfIsUnique() {
        assertThat(jdbc.queryForList("""
                SELECT regexp_replace(pg_get_indexdef(i.indexrelid), '^CREATE UNIQUE INDEX \\S+ ON public.(\\S+) USING btree ',
                                      '\\1 ')
                FROM pg_index i
                WHERE i.indisunique AND NOT i.indisprimary AND i.indrelid::regclass::text <> 'flyway_schema_history'
                  AND i.indrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace)
                """, String.class)).containsExactlyInAnyOrder(
                "app_user (display_name_key)",
                "calendar_feed (participant_id) WHERE ((replaced_at IS NULL) AND (participant_id IS NOT NULL))",
                "calendar_feed (token)",
                "calendar_feed (user_id) WHERE ((replaced_at IS NULL) AND (user_id IS NOT NULL))",
                "game_session (join_code)",
                "generator_form (project_id, name)",
                "generator_project (owner, name)",
                "generator_table (project_id, name)",
                "hit_location (table_id, location_number)",
                "image (session_id, builtin) WHERE (builtin IS NOT NULL)",
                "image_data (session_id, sha256)",
                "library_label (lower((name)::text))",
                "participant (rejoin_key_hash)",
                "participant (session_id, user_id) WHERE (user_id IS NOT NULL)",
                "spring_session (session_id)",
                "user_identity (provider, subject)");
    }
}
