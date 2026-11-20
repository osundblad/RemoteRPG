package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;

/** What rows are looked up or deleted by has an index, so it never takes a scan of the whole table. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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
}
