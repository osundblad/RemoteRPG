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

/** The users from before Discord and Telegram sign-in keep signing in with Google, as one of their ways. */
class UserIdentityMigrationTests {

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
    void everyGoogleUserGetsAGoogleIdentity() throws Exception {
        flyway("78").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO app_user (id, google_sub, email, name, status, admin, created_at, last_signed_in_at)"
                    + " VALUES ('00000000-0000-0000-0000-0000000000a1', 'sub-1', 'olle@example.com', 'Olle',"
                    + " 'APPROVED', false, now(), now())");

            flyway("79").migrate();

            try (ResultSet rs = st.executeQuery("SELECT user_id, provider, subject, email, email_verified, name"
                    + " FROM user_identity")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getString("user_id")).isEqualTo("00000000-0000-0000-0000-0000000000a1");
                assertThat(rs.getString("provider")).isEqualTo("GOOGLE");
                assertThat(rs.getString("subject")).isEqualTo("sub-1");
                assertThat(rs.getString("email")).isEqualTo("olle@example.com");
                assertThat(rs.getBoolean("email_verified")).isFalse();
                assertThat(rs.next()).isFalse();
            }
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM information_schema.columns"
                    + " WHERE table_name = 'app_user' AND column_name = 'google_sub'")) {
                rs.next();
                assertThat(rs.getInt(1)).isZero();
            }
            // Someone who signs in only with Telegram has no email.
            st.execute("INSERT INTO app_user (id, email, name, status, admin, created_at, last_signed_in_at)"
                    + " VALUES (gen_random_uuid(), NULL, 'Tg', 'PENDING', false, now(), now())");
        }
    }
}
