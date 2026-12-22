package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.Ports;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The development database ({@link DevContainersConfiguration}) is published on this computer's loopback address
 * alone, never on the network. Tried on a throwaway container with the tests' image, so the development volume is
 * never touched.
 */
class DevDatabaseAddressTests {

    @Test
    void theDevelopmentDatabaseIsReachedFromThisComputerOnly() throws SQLException {
        try (PostgreSQLContainer postgres = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                .withCreateContainerCmdModifier(DevContainersConfiguration::onThisMachineOnly)) {
            postgres.start();

            Ports.Binding[] bindings = postgres.getContainerInfo().getNetworkSettings().getPorts().getBindings()
                    .get(ExposedPort.tcp(DevContainersConfiguration.POSTGRES_PORT));
            assertThat(bindings).isNotEmpty().extracting(Ports.Binding::getHostIp).containsOnly("127.0.0.1");
            try (Connection connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                    postgres.getPassword()); ResultSet one = connection.createStatement().executeQuery("SELECT 1")) {
                assertThat(one.next()).isTrue();
            }
        }
    }
}
