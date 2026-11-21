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

/** V97 drops the fog state's version and its sequence, and leaves the fog states stored before it as they were. */
class DropFogStateVersionMigrationTests {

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

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";
    private static final String MAP = "00000000-0000-0000-0000-000000000002";

    @Test
    void theVersionAndItsSequenceGo_theFogStaysAsItWas() throws Exception {
        flyway("96").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('" + SESSION + "', 'Foggy', 'CODE0001', now(), '{}')");
            st.execute("INSERT INTO game_map (id, session_id, name, sort_order, created_at) VALUES ('" + MAP + "', '"
                    + SESSION + "', 'Map', 0, now())");
            st.execute("INSERT INTO fog_state (map_id, visible, explored, seen_walls, sight, updated_at) VALUES ('"
                    + MAP + "', '\\x0102', '\\x03', '\\x04', '\\x05', '2026-11-21T10:00:00Z')");

            flyway("97").migrate();

            try (ResultSet rs = st.executeQuery("SELECT encode(visible, 'hex'), encode(explored, 'hex'),"
                    + " encode(seen_walls, 'hex'), encode(sight, 'hex'), updated_at = '2026-11-21T10:00:00Z'"
                    + " FROM fog_state WHERE map_id = '" + MAP + "'")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getString(1)).isEqualTo("0102");
                assertThat(rs.getString(2)).isEqualTo("03");
                assertThat(rs.getString(3)).isEqualTo("04");
                assertThat(rs.getString(4)).isEqualTo("05");
                assertThat(rs.getBoolean(5)).isTrue();
            }
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM information_schema.columns"
                    + " WHERE table_name = 'fog_state' AND column_name = 'version'")) {
                rs.next();
                assertThat(rs.getInt(1)).isZero();
            }
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM information_schema.sequences"
                    + " WHERE sequence_name = 'fog_state_version'")) {
                rs.next();
                assertThat(rs.getInt(1)).isZero();
            }
        }
    }
}
