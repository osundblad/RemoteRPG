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
import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** The one tables project a campaign's derived values rolled on becomes the only one of its list of them. */
class CampaignTablesProjectsMigrationTests {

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
    void theLinkedProjectBecomesAListOfOne() throws Exception {
        flyway("71").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('00000000-0000-0000-0000-000000000001', 'Linked', 'CODE0001', now(), "
                    + "'{\"trackExperience\": true, \"tablesProjectId\": \"00000000-0000-0000-0000-0000000000aa\"}'), "
                    + "('00000000-0000-0000-0000-000000000002', 'Unlinked', 'CODE0002', now(), "
                    + "'{\"tablesProjectId\": null}'), "
                    + "('00000000-0000-0000-0000-000000000003', 'Older', 'CODE0003', now(), '{}')");

            flyway("72").migrate();

            Map<String, String> rules = new LinkedHashMap<>();
            try (ResultSet rs = st.executeQuery("SELECT name, rules::jsonb::text FROM game_session ORDER BY name")) {
                while (rs.next()) {
                    rules.put(rs.getString(1), rs.getString(2));
                }
            }
            assertThat(rules).containsExactly(
                    Map.entry("Linked", "{\"trackExperience\": true, "
                            + "\"tablesProjectIds\": [\"00000000-0000-0000-0000-0000000000aa\"]}"),
                    Map.entry("Older", "{}"),
                    Map.entry("Unlinked", "{}"));
        }
    }
}
