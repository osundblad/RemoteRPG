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
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Table projects owned by an email go to the user with that email (V86), so they stay theirs when it changes. */
class ProjectOwnerMigrationTests {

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
    void projectsGoToTheUserWithTheirEmail() throws Exception {
        flyway("85").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            // Two users once had Ann's email; the one who signed in last is her
            st.execute("INSERT INTO app_user (id, email, status, created_at, last_signed_in_at, display_name) VALUES "
                    + "('00000000-0000-0000-0000-00000000000a', 'ann@example.com', 'APPROVED', now(), now(), 'Ann'), "
                    + "('00000000-0000-0000-0000-00000000000b', 'ANN@example.com', 'APPROVED', now(),"
                    + " now() - interval '1 day', 'Old Ann'), "
                    + "('00000000-0000-0000-0000-00000000000c', null, 'APPROVED', now(), now(), 'Telegram Tim')");
            st.execute("INSERT INTO generator_project (id, owner_email, owner_name, name, created_at, updated_at) VALUES "
                    + "(gen_random_uuid(), 'Ann@Example.com', 'Ann', 'Loot', now(), now()), "
                    + "(gen_random_uuid(), 'user:00000000-0000-0000-0000-00000000000c', 'Tim', 'Names', now(), now()), "
                    + "(gen_random_uuid(), 'local', 'GM', 'Weather', now(), now()), "
                    + "(gen_random_uuid(), 'gone@example.com', 'Gone', 'Old', now(), now())");

            flyway("86").migrate();

            Map<String, String> owners = new HashMap<>();
            try (ResultSet rs = st.executeQuery("SELECT name, owner FROM generator_project")) {
                while (rs.next()) {
                    owners.put(rs.getString(1), rs.getString(2));
                }
            }
            assertThat(owners).containsEntry("Loot", "user:00000000-0000-0000-0000-00000000000a")
                    .containsEntry("Names", "user:00000000-0000-0000-0000-00000000000c")
                    .containsEntry("Weather", "local")
                    .containsEntry("Old", "gone@example.com");
        }
    }
}
