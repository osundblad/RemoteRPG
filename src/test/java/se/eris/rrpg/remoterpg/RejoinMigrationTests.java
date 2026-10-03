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

/** Players that joined before rejoin keys existed get a key too, so they can use the feature. */
class RejoinMigrationTests {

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

    @Test
    void existingParticipantsGetDistinctKeys() throws Exception {
        flyway("10").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at) "
                    + "VALUES ('00000000-0000-0000-0000-000000000001', 'Old', 'OLDCODE1', now())");
            st.execute("INSERT INTO participant (id, session_id, display_name, role, created_at) VALUES "
                    + "(gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'GM', 'GM', now()), "
                    + "(gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'Alice', 'PLAYER', now())");

            flyway("11").migrate();

            try (ResultSet rs = st.executeQuery(
                    "SELECT count(DISTINCT rejoin_key), count(*), min(length(rejoin_key)) FROM participant")) {
                rs.next();
                assertThat(rs.getLong(1)).isEqualTo(2);
                assertThat(rs.getLong(2)).isEqualTo(2);
                assertThat(rs.getInt(3)).isEqualTo(64);
            }
        }
    }
}
