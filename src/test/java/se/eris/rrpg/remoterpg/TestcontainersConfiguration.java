package se.eris.rrpg.remoterpg;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    /**
     * The database's image in every test and in development: production's (docker-compose.yaml), so they run on the
     * same Postgres as it does and kept data stays readable.
     */
    public static final DockerImageName POSTGRES = DockerImageName.parse("postgres:18-alpine");

    @Bean
    @ServiceConnection
    public PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(POSTGRES);
    }

}
