package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** V97 drops the fog state's version and its sequence, and leaves the fog states stored before it as they were. */
@Tag(TestTags.DOCKER)
class DropFogStateVersionMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";
    private static final String MAP = "00000000-0000-0000-0000-000000000002";

    @Test
    void theVersionAndItsSequenceGo_theFogStaysAsItWas() throws Exception {
        db.migrate("96");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                + "('" + SESSION + "', 'Foggy', 'CODE0001', now(), '{}')");
        db.execute("INSERT INTO game_map (id, session_id, name, sort_order, created_at) VALUES ('" + MAP + "', '"
                + SESSION + "', 'Map', 0, now())");
        db.execute("INSERT INTO fog_state (map_id, visible, explored, seen_walls, sight, updated_at) VALUES ('"
                + MAP + "', '\\x0102', '\\x03', '\\x04', '\\x05', '2026-11-21T10:00:00Z')");

        db.migrate("97");

        assertThat(db.query("SELECT encode(visible, 'hex'), encode(explored, 'hex'),"
                + " encode(seen_walls, 'hex'), encode(sight, 'hex'), updated_at = '2026-11-21T10:00:00Z'"
                + " FROM fog_state WHERE map_id = '" + MAP + "'",
                rs -> List.of(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5))))
                .containsExactly(List.of("0102", "03", "04", "05", true));
        assertThat(db.queryLong("SELECT count(*) FROM information_schema.columns"
                + " WHERE table_name = 'fog_state' AND column_name = 'version'")).isZero();
        assertThat(db.queryLong("SELECT count(*) FROM information_schema.sequences"
                + " WHERE sequence_name = 'fog_state_version'")).isZero();
    }
}
