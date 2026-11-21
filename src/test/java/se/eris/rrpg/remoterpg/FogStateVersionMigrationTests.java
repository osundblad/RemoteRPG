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
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * V96 gives the fog states stored before it a version each, all different, and later writes take new ones from the
 * same sequence.
 */
class FogStateVersionMigrationTests {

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

    @Test
    void storedFogStatesGetVersionsOfTheirOwn_andLaterWritesNewOnes() throws Exception {
        flyway("95").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('" + SESSION + "', 'Foggy', 'CODE0001', now(), '{}')");
            for (int i = 1; i <= 3; i++) {
                String map = "00000000-0000-0000-0000-00000000000" + i;
                st.execute("INSERT INTO game_map (id, session_id, name, sort_order, created_at) VALUES ('" + map + "', '" + SESSION
                        + "', 'Map " + i + "', " + i + ", now())");
                st.execute("INSERT INTO fog_state (map_id, visible, explored, seen_walls, sight, updated_at) VALUES ('"
                        + map + "', '\\x01', '\\x01', '\\x', '\\x', now())");
            }

            flyway("96").migrate();

            List<Long> versions = new ArrayList<>();
            try (ResultSet rs = st.executeQuery("SELECT version FROM fog_state")) {
                while (rs.next()) {
                    versions.add(rs.getLong(1));
                }
            }
            assertThat(versions).hasSize(3).doesNotHaveDuplicates();
            try (ResultSet rs = st.executeQuery("SELECT nextval('fog_state_version')")) {
                rs.next();
                assertThat(rs.getLong(1)).isGreaterThan(versions.stream().mapToLong(Long::longValue).max().orElseThrow());
            }
        }
    }
}
