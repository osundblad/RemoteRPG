package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** The tables there already are get what they count as (V143), as those saved later do. */
@Tag(TestTags.DOCKER)
class TableSizeMigrationTests {

    private static final String SHORT_ROWS = "{\"name\":\"t\",\"entries\":[" + "{},".repeat(999) + "{}]}";

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static void insert(String name, String content, String problem) throws Exception {
        db.execute("INSERT INTO generator_table (id, project_id, name, content, problem, updated_at) VALUES"
                + " (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '" + name + "', '" + content + "', "
                + problem + ", now())");
    }

    @Test
    void theTablesThereAreAlreadyAndNewOnesGetTheirSize() throws Exception {
        db.migrate("142");
        db.execute("INSERT INTO generator_project (id, owner, owner_name, name, created_at, updated_at) VALUES"
                + " ('00000000-0000-0000-0000-000000000001', 'local', 'GM', 'Loot', now(), now())");
        insert("before", SHORT_ROWS, "null");
        insert("broken", SHORT_ROWS, "'no weight'");
        insert("long", "x".repeat(5_000), "null");

        db.migrate("143");
        insert("after", SHORT_ROWS, "null");

        int length = SHORT_ROWS.length();
        // 1,001 objects, six quotes and the text, by twelve
        String size = Integer.toString((length + 1_001 * 150 + 6 * 70) / 12);
        Map<String, String> sizes = db.queryMap("SELECT name, size_once_read::text FROM generator_table");
        assertThat(sizes).containsOnly(Map.entry("before", size), Map.entry("after", size),
                Map.entry("broken", Integer.toString(length)), Map.entry("long", "5000"));
    }
}
