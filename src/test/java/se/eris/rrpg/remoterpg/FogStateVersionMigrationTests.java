package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * V96 gives the fog states stored before it a version each, all different, and later writes take new ones from the
 * same sequence.
 */
@Tag(TestTags.DOCKER)
class FogStateVersionMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";

    @Test
    void storedFogStatesGetVersionsOfTheirOwn_andLaterWritesNewOnes() throws Exception {
        db.migrate("95");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                + "('" + SESSION + "', 'Foggy', 'CODE0001', now(), '{}')");
        for (int i = 1; i <= 3; i++) {
            String map = "00000000-0000-0000-0000-00000000000" + i;
            db.execute("INSERT INTO game_map (id, session_id, name, sort_order, created_at) VALUES ('" + map + "', '"
                    + SESSION + "', 'Map " + i + "', " + i + ", now())");
            db.execute("INSERT INTO fog_state (map_id, visible, explored, seen_walls, sight, updated_at) VALUES ('"
                    + map + "', '\\x01', '\\x01', '\\x', '\\x', now())");
        }

        db.migrate("96");

        List<Long> versions = db.query("SELECT version FROM fog_state", rs -> rs.getLong(1));
        assertThat(versions).hasSize(3).doesNotHaveDuplicates();
        assertThat(db.queryLong("SELECT nextval('fog_state_version')"))
                .isGreaterThan(versions.stream().mapToLong(Long::longValue).max().orElseThrow());
    }
}
