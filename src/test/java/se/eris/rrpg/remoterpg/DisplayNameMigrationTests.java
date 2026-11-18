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
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Users from before display names get one: their name, numbered when it repeats, and unique ignoring case after. */
class DisplayNameMigrationTests {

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

    private static void user(Statement st, String email, String name, int minute) throws SQLException {
        st.execute("INSERT INTO app_user (id, email, name, status, admin, created_at, last_signed_in_at) VALUES"
                + " (gen_random_uuid(), " + (email == null ? "NULL" : "'" + email + "'") + ", "
                + (name == null ? "NULL" : "'" + name + "'") + ", 'APPROVED', false,"
                + " timestamp '2026-11-18 10:00' + interval '" + minute + " minutes', now())");
    }

    @Test
    void existingUsersGetUniqueNames() throws Exception {
        flyway("79").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            user(st, "olle@example.com", "  Olle  ", 1);
            user(st, "other@example.com", "olle", 2);
            user(st, "sam@example.com", null, 3);
            user(st, null, null, 4);

            flyway("80").migrate();

            List<String> names = new ArrayList<>();
            try (ResultSet rs = st.executeQuery("SELECT display_name FROM app_user ORDER BY created_at")) {
                while (rs.next()) {
                    names.add(rs.getString(1));
                }
            }
            assertThat(names).containsExactly("Olle", "olle 2", "sam", "Player");
            assertThatThrownBy(() -> st.execute("UPDATE app_user SET display_name = 'SAM' WHERE name IS NULL"))
                    .isInstanceOf(SQLException.class);
        }
    }
}
