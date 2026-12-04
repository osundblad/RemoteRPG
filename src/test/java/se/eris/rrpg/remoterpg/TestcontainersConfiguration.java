package se.eris.rrpg.remoterpg;

import org.springframework.boot.jdbc.autoconfigure.JdbcConnectionDetails;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.testcontainers.utility.DockerImageName;

/**
 * The database of a Spring context of the tests: a new, empty one of its own in the run's one Postgres container
 * ({@link SharedPostgres}), so a context sees only what its own tests made, and a context more costs a database
 * rather than a container.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    /**
     * The database's image as docker-compose.yaml names it for production, its tag and the digest it is pinned to
     * (PostgresImageTests checks that the two files agree).
     */
    static final String POSTGRES_PINNED =
            "postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71";

    /**
     * The database's image in every test: production's, pinned to the same digest, so they run on the same Postgres
     * as it does and kept data stays readable. Testcontainers reads no tag beside a digest, so it is named by the
     * digest alone.
     */
    public static final DockerImageName POSTGRES =
            DockerImageName.parse("postgres@" + POSTGRES_PINNED.substring(POSTGRES_PINNED.indexOf("sha256:")));

    @Bean
    JdbcConnectionDetails jdbcConnectionDetails() {
        String url = SharedPostgres.newDatabase("context");
        String username = SharedPostgres.container().getUsername();
        String password = SharedPostgres.container().getPassword();
        return new JdbcConnectionDetails() {
            @Override
            public String getUsername() {
                return username;
            }

            @Override
            public String getPassword() {
                return password;
            }

            @Override
            public String getJdbcUrl() {
                return url;
            }
        };
    }
}
