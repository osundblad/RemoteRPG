package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.DockerClient;
import com.github.dockerjava.api.model.Bind;
import com.github.dockerjava.api.model.Container;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.Ports;
import com.github.dockerjava.api.model.Volume;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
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
@Tag(TestTags.DOCKER)
@Tag(TestTags.SLOW)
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
     * After a restart of Docker or the computer the kept container is there but stopped: it is started again, while
     * one with another label stays stopped. Here with names and volumes of the test's own.
     */
    @Test
    void aStoppedContainerMadeAsThisConfigurationMakesItIsStartedAgain() {
        String name = "rrpg-restart-test-" + UUID.randomUUID();
        String other = "rrpg-restart-other-" + UUID.randomUUID();
        String volume = "rrpg-restart-test-" + UUID.randomUUID();
        String otherVolume = "rrpg-restart-other-" + UUID.randomUUID();
        DockerClient docker = DockerClientFactory.instance().client();
        try (PostgreSQLContainer kept = kept(name, volume, SETTINGS, true);
             PostgreSQLContainer madeOtherwise = kept(other, otherVolume, "1 made before", true)) {
            kept.start();
            madeOtherwise.start();
            docker.stopContainerCmd(kept.getContainerId()).exec();
            docker.stopContainerCmd(madeOtherwise.getContainerId()).exec();

            assertThat(DevContainersConfiguration.startIfStopped(docker, name, volume))
                    .isEqualTo(kept.getContainerId());
            assertThat(DevContainersConfiguration.startIfStopped(docker, other, otherVolume)).isNull();
            assertThat(DevContainersConfiguration.startIfStopped(docker, name, volume)).as("already running").isNull();

            assertThat(isRunning(docker, kept.getContainerId())).isTrue();
            assertThat(isRunning(docker, madeOtherwise.getContainerId())).isFalse();
        } finally {
            docker.removeVolumeCmd(volume).exec();
            docker.removeVolumeCmd(otherVolume).exec();
        }
    }

    /**
     * The kept container is not started while a container made otherwise runs on the volume: the guard refuses first,
     * so two Postgres servers never share the data. The other one is mounted beside its data folder here.
     */
    @Test
    void theKeptContainerIsNotStartedBesideAnotherOnTheVolume() {
        String name = "rrpg-kept-test-" + UUID.randomUUID();
        String volume = "rrpg-kept-test-" + UUID.randomUUID();
        DockerClient docker = DockerClientFactory.instance().client();
        try (PostgreSQLContainer kept = kept(name, volume, SETTINGS, true);
             PostgreSQLContainer madeBefore = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                     .withLabel(DevContainersConfiguration.SETTINGS_LABEL, "1 made before")
                     .withCreateContainerCmdModifier(cmd -> cmd.getHostConfig()
                             .withBinds(new Bind(volume, new Volume("/guard"))))) {
            kept.start();
            docker.stopContainerCmd(kept.getContainerId()).exec();
            madeBefore.start();
            String startedAt = startedAt(docker, kept.getContainerId());

            assertThatThrownBy(() -> DevContainersConfiguration.startKept(docker, name, volume))
                    .isInstanceOf(IllegalStateException.class).hasMessageContaining(madeBefore.getContainerId());
            assertThat(startedAt(docker, kept.getContainerId())).as("never started").isEqualTo(startedAt);
        } finally {
            docker.removeVolumeCmd(volume).exec();
        }
    }

    /**
     * A stopped container under the name with today's label is looked at before it is started, as the label is only
     * a claim: published on every address, without the volume as its data, privileged or with another mount, it is
     * never started, and the start is refused, naming it.
     */
    @ParameterizedTest
    @ValueSource(strings = {"published everywhere", "without the volume", "privileged", "with another mount"})
    void aKeptContainerNotMadeSoIsNeverStarted(String how) {
        String name = "rrpg-kept-other-" + UUID.randomUUID();
        String volume = "rrpg-kept-other-" + UUID.randomUUID();
        boolean withTheVolume = !how.equals("without the volume");
        DockerClient docker = DockerClientFactory.instance().client();
        try (PostgreSQLContainer kept = kept(name, withTheVolume ? volume : null, SETTINGS,
                !how.equals("published everywhere")).withCreateContainerCmdModifier(cmd -> {
                    if (how.equals("privileged")) {
                        cmd.getHostConfig().withPrivileged(true);
                    }
                    if (how.equals("with another mount")) {
                        cmd.getHostConfig().withBinds(
                                new Bind(volume, new Volume(DevContainersConfiguration.DATA_FOLDER)),
                                new Bind(volume + "-other", new Volume("/other")));
                    }
                })) {
            kept.start();
            docker.stopContainerCmd(kept.getContainerId()).exec();
            String startedAt = startedAt(docker, kept.getContainerId());

            assertThatThrownBy(() -> DevContainersConfiguration.startKept(docker, name, volume))
                    .isInstanceOf(IllegalStateException.class).hasMessageContaining("is not as this backend makes it")
                    .hasMessageContaining(kept.getContainerId());
            assertThat(startedAt(docker, kept.getContainerId())).as("never started").isEqualTo(startedAt);
        } finally {
            if (withTheVolume) {
                docker.removeVolumeCmd(volume).exec();
            }
            if (how.equals("with another mount")) {
                docker.removeVolumeCmd(volume + "-other").exec();
            }
        }
    }

    /**
     * A throwaway Postgres under the name with that settings label, with the volume (when given) as its data folder,
     * published on this computer alone or, as Docker does by default, on every address.
     */
    private static PostgreSQLContainer kept(String name, @Nullable String volume, String settings,
                                            boolean onThisMachineOnly) {
        return new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES)
                .withLabel(DevContainersConfiguration.SETTINGS_LABEL, settings)
                .withCreateContainerCmdModifier(cmd -> {
                    cmd.withName(name);
                    if (volume != null) {
                        cmd.getHostConfig().withBinds(new Bind(volume,
                                new Volume(DevContainersConfiguration.DATA_FOLDER)));
                    }
                    if (onThisMachineOnly) {
                        DevContainersConfiguration.onThisMachineOnly(cmd);
                    }
                });
    }

    private static String startedAt(DockerClient docker, String id) {
        return docker.inspectContainerCmd(id).exec().getState().getStartedAt();
    }

    private static boolean isRunning(DockerClient docker, String id) {
        return Boolean.TRUE.equals(docker.inspectContainerCmd(id).exec().getState().getRunning());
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
