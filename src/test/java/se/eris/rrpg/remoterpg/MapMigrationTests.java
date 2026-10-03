package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;

/** Campaigns created before the multiple maps feature must keep everything on one revealed map. */
class MapMigrationTests {

    static PostgreSQLContainer postgres;

    @BeforeAll
    static void start() {
        postgres = new PostgreSQLContainer(DockerImageName.parse("postgres:latest"));
        postgres.start();
    }

    @AfterAll
    static void stop() {
        postgres.stop();
    }

    private Flyway flyway(String target) {
        return Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .target(target)
                .load();
    }

    private long count(Statement st, String sql) throws Exception {
        try (ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getLong(1);
        }
    }

    @Test
    void existingCampaignsGetOneRevealedMapHoldingTheirContent() throws Exception {
        flyway("9").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("""
                    INSERT INTO game_session (id, name, join_code, map_image_id, created_at, world_width, world_height,
                                              fog_enabled, auto_recalculate_fog)
                    VALUES ('00000000-0000-0000-0000-000000000001', 'Old', 'OLDCODE1', NULL, now(), 3000, 2000, TRUE, TRUE),
                           ('00000000-0000-0000-0000-000000000002', 'Empty', 'OLDCODE2', NULL, now(), 2100, 1400, FALSE, FALSE)
                    """);
            st.execute("""
                    INSERT INTO token (id, session_id, type, label, x, y, color, created_at)
                    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'NPC', 'Rat', 1, 1, '#000000', now())
                    """);
            st.execute("""
                    INSERT INTO stroke (id, session_id, color, width, points, created_at)
                    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '#000000', 3, '0,0,1,1', now())
                    """);
            st.execute("""
                    INSERT INTO wall (id, session_id, x1, y1, x2, y2, kind, created_at)
                    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 0, 0, 1, 1, 'WALL', now())
                    """);
            st.execute("""
                    INSERT INTO fog_state (session_id, visible, explored, updated_at)
                    VALUES ('00000000-0000-0000-0000-000000000001', '\\x00', '\\x01', now())
                    """);
        }

        flyway("10").migrate();

        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            assertThat(count(st, "SELECT count(*) FROM game_map")).isEqualTo(2);
            assertThat(count(st, "SELECT count(*) FROM game_map WHERE revealed")).isEqualTo(2);
            assertThat(count(st, """
                    SELECT count(*) FROM game_map WHERE session_id = '00000000-0000-0000-0000-000000000001'
                      AND world_width = 3000 AND world_height = 2000 AND fog_enabled AND auto_recalculate_fog
                    """)).isEqualTo(1);
            assertThat(count(st, """
                    SELECT count(*) FROM token t JOIN game_map m ON m.id = t.map_id AND m.session_id = t.session_id
                    """)).isEqualTo(1);
            assertThat(count(st, """
                    SELECT count(*) FROM stroke s JOIN game_map m ON m.id = s.map_id AND m.session_id = s.session_id
                    """)).isEqualTo(1);
            assertThat(count(st, """
                    SELECT count(*) FROM wall w JOIN game_map m ON m.id = w.map_id AND m.session_id = w.session_id
                    """)).isEqualTo(1);
            assertThat(count(st, """
                    SELECT count(*) FROM fog_state f JOIN game_map m ON m.id = f.map_id
                    WHERE m.session_id = '00000000-0000-0000-0000-000000000001'
                    """)).isEqualTo(1);

            // Deleting a map takes its content along.
            st.execute("DELETE FROM game_map WHERE session_id = '00000000-0000-0000-0000-000000000001'");
            assertThat(count(st, "SELECT count(*) FROM token")).isZero();
            assertThat(count(st, "SELECT count(*) FROM fog_state")).isZero();
        }
    }
}
