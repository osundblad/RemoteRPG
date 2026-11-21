package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import se.eris.rrpg.remoterpg.config.BeforeV86ProjectNames;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Table projects owned by an email go to the user with that email (V86), so they stay theirs when it changes; projects
 * of one name under emails that differ only in case are renamed first ({@link BeforeV86ProjectNames}).
 */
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

    /** Migrates to {@code target} as the app does, with the guard before V86. */
    private Flyway flyway(String target) {
        return flyway(postgres.getJdbcUrl(), target, true);
    }

    private Flyway flyway(String url, String target, boolean guarded) {
        var configuration = Flyway.configure()
                .dataSource(url, postgres.getUsername(), postgres.getPassword())
                .target(target);
        if (guarded) {
            configuration.callbacks(new BeforeV86ProjectNames());
        }
        return configuration.load();
    }

    /** A new, empty database in the container, for a test that migrates from the start. */
    private static String freshDatabase(String name) throws Exception {
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("CREATE DATABASE " + name);
        }
        return postgres.getJdbcUrl().replace("/" + postgres.getDatabaseName(), "/" + name);
    }

    private static Connection connect(String url) throws Exception {
        return DriverManager.getConnection(url, postgres.getUsername(), postgres.getPassword());
    }

    /**
     * Bob's projects as an old database may hold them, before V86: two called Loot under his email in another case,
     * besides his own Loot changed last and a Loot (2) of his, and two with the longest name a project may have.
     */
    private static void insertClashingProjects(Statement st, String longName) throws Exception {
        st.execute("INSERT INTO app_user (id, email, status, created_at, last_signed_in_at, display_name) VALUES "
                + "('00000000-0000-0000-0000-0000000000b0', 'bob@example.com', 'APPROVED', now(), now(), 'Bob')");
        st.execute("INSERT INTO generator_project (id, owner_email, owner_name, name, created_at, updated_at) VALUES "
                + "('00000000-0000-0000-0000-000000000001', 'bob@example.com', 'Bob', 'Loot', now(), now()), "
                + "('00000000-0000-0000-0000-000000000002', 'Bob@Example.com', 'Bob', 'Loot', now(),"
                + " now() - interval '1 day'), "
                + "('00000000-0000-0000-0000-000000000003', 'BOB@example.com', 'Bob', 'Loot', now(),"
                + " now() - interval '2 days'), "
                + "('00000000-0000-0000-0000-000000000004', 'bob@example.com', 'Bob', 'Loot (2)', now(), now()), "
                + "('00000000-0000-0000-0000-000000000005', 'bob@example.com', 'Bob', '" + longName + "', now(),"
                + " now()), "
                + "('00000000-0000-0000-0000-000000000006', 'Bob@example.com', 'Bob', '" + longName + "', now(),"
                + " now() - interval '1 day')");
    }

    @Test
    void projectsOfOneNameUnderEmailsDifferingInCase_areRenamedSoV86CanGiveThemToTheirUser() throws Exception {
        String url = freshDatabase("clashing");
        String longName = "x".repeat(100);
        flyway(url, "85", true).migrate();
        try (Connection c = connect(url); Statement st = c.createStatement()) {
            insertClashingProjects(st, longName);

            flyway(url, "86", true).migrate();

            Map<String, String> names = new HashMap<>();
            try (ResultSet rs = st.executeQuery("SELECT id, name, owner FROM generator_project")) {
                while (rs.next()) {
                    names.put(rs.getString(1).substring(35), rs.getString(2));
                    assertThat(rs.getString(3)).isEqualTo("user:00000000-0000-0000-0000-0000000000b0");
                }
            }
            // The one changed last keeps its name; the others get the first numbers free, Loot (2) being taken
            assertThat(names).containsEntry("1", "Loot")
                    .containsEntry("2", "Loot (3)")
                    .containsEntry("3", "Loot (4)")
                    .containsEntry("4", "Loot (2)")
                    .containsEntry("5", longName)
                    .containsEntry("6", "x".repeat(96) + " (2)");
        }
    }

    @Test
    void withoutTheGuard_V86FailsOnSuchProjects() throws Exception {
        String url = freshDatabase("unguarded");
        flyway(url, "85", false).migrate();
        try (Connection c = connect(url); Statement st = c.createStatement()) {
            insertClashingProjects(st, "y".repeat(100));
        }

        assertThatThrownBy(() -> flyway(url, "86", false).migrate())
                .hasStackTraceContaining("generator_project_name_unique");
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
