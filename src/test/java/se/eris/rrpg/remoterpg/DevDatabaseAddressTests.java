package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.DockerClient;
import com.github.dockerjava.api.model.Bind;
import com.github.dockerjava.api.model.Container;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.Ports;
import com.github.dockerjava.api.model.Volume;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.eris.rrpg.remoterpg.DevContainersConfiguration.Running;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The development database ({@link DevContainersConfiguration}) is published on this computer's loopback address
 * alone, never on the network, and it does not start beside a container it would not use again. Tried on throwaway
 * containers and volumes with the tests' image, so the development volume is never touched.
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

    private static final String SETTINGS = DevContainersConfiguration.SETTINGS;

    @Test
    void aContainerPublishedOnTheNetworkStopsTheStart_namingWhatToRemove() {
        List<Running> running = List.of(new Running("0ld", null, List.of("0.0.0.0", "::")),
                new Running("n3w", SETTINGS, List.of("127.0.0.1")));

        assertThatThrownBy(() -> DevContainersConfiguration.refuseOtherContainers(running))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("docker rm -f 0ld (")
                .hasMessageNotContaining("n3w");
    }

    @Test
    void aContainerNotPublishedAtAllStopsTheStartToo() {
        assertThatThrownBy(() -> DevContainersConfiguration.refuseOtherContainers(
                List.of(new Running("unpublished", SETTINGS, List.of()))))
                .hasMessageContaining("docker rm -f unpublished");
    }

    /**
     * A container on this computer alone but made otherwise (by another branch, with another image, or before the
     * settings label) stops the start too: Testcontainers would make a second one beside it.
     */
    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"1 postgres:17-alpine on 127.0.0.1", "0 an older way"})
    void aContainerMadeOtherwiseStopsTheStart_evenOnThisComputerAlone(String settings) {
        assertThatThrownBy(() -> DevContainersConfiguration.refuseOtherContainers(
                List.of(new Running("other", settings, List.of("127.0.0.1")))))
                .hasMessageContaining("docker rm -f other");
    }

    @Test
    void theContainerThisConfigurationMakes_orNoneAtAll_letsItStart() {
        assertThatCode(() -> DevContainersConfiguration.refuseOtherContainers(List.of())).doesNotThrowAnyException();
        assertThatCode(() -> DevContainersConfiguration.refuseOtherContainers(
                List.of(new Running("n3w", SETTINGS, List.of("127.0.0.1"))))).doesNotThrowAnyException();
    }

    /**
     * The guard sees the containers on a volume as Docker gives them, with their settings label: here a throwaway one
     * on a volume of its own.
     */
    @Test
    void theContainersOnAVolumeAreFoundWithTheAddressesTheyArePublishedOn() {
        String volume = "rrpg-guard-test-" + UUID.randomUUID();
        DockerClient docker = DockerClientFactory.instance().client();
        // Mounted beside the data folder, not as it: only the listing by volume is tried here.
        try (PostgreSQLContainer postgres = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                .withLabel(DevContainersConfiguration.SETTINGS_LABEL, SETTINGS)
                .withCreateContainerCmdModifier(cmd -> {
                    cmd.getHostConfig().withBinds(new Bind(volume, new Volume("/guard")));
                    DevContainersConfiguration.onThisMachineOnly(cmd);
                })) {
            postgres.start();

            assertThat(DevContainersConfiguration.runningOnVolume(docker, volume))
                    .containsExactly(new Running(postgres.getContainerId(), SETTINGS, List.of("127.0.0.1")));
        } finally {
            docker.removeVolumeCmd(volume).exec();
        }
        assertThat(DevContainersConfiguration.runningOnVolume(docker, volume)).isEmpty();
    }

    /**
     * A container made otherwise under the one name is refused by Docker while the first one exists, so a backend that
     * would make a second Postgres on the data fails to start instead: here with a name and volume of the test's own.
     */
    @Test
    void aSecondContainerUnderTheOneNameIsRefused() {
        String name = "rrpg-name-test-" + UUID.randomUUID();
        DockerClient docker = DockerClientFactory.instance().client();
        try (PostgreSQLContainer first = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                .withCreateContainerCmdModifier(cmd -> cmd.withName(name));
             PostgreSQLContainer second = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                     .withEnv("MADE", "otherwise")
                     .withCreateContainerCmdModifier(cmd -> cmd.withName(name))) {
            first.start();

            assertThatThrownBy(second::start).isInstanceOf(RuntimeException.class);
            assertThat(docker.listContainersCmd().withShowAll(true).withNameFilter(List.of(name)).exec())
                    .extracting(Container::getId).containsExactly(first.getContainerId());
        }
    }
}
