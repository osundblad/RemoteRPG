package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.command.InspectContainerResponse;
import com.github.dockerjava.api.command.InspectImageResponse;
import com.github.dockerjava.api.model.Capability;
import com.github.dockerjava.api.model.ContainerConfig;
import com.github.dockerjava.api.model.Device;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.HostConfig;
import com.github.dockerjava.api.model.PortBinding;
import com.github.dockerjava.api.model.Ports;
import com.github.dockerjava.api.model.Volume;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * What a stopped development database container must be for {@link DevContainersConfiguration#madeAsKept} to start
 * it again: as that configuration makes it, and given nothing more than Postgres needs. Judged on Docker's
 * descriptions built here, so no Docker is needed.
 */
class KeptContainerCheckTests {

    private static final String VOLUME = "rrpg-dev-db";
    private static final String IMAGE_ID = "sha256:5ea1ed";
    private static final List<String> IMAGE_ENV = List.of("PATH=/usr/local/bin:/usr/bin:/bin", "PG_MAJOR=18");
    private static final List<String> ENTRYPOINT = List.of("docker-entrypoint.sh");

    /** A container as the configuration makes it, and the image it runs, each changed as a case asks. */
    static final class Made {
        final HostConfig host = HostConfig.newHostConfig()
                .withPortBindings(new PortBinding(Ports.Binding.bindIp("127.0.0.1"),
                        ExposedPort.tcp(DevContainersConfiguration.POSTGRES_PORT)))
                .withIpcMode("private");
        final ContainerConfig config = new ContainerConfig()
                .withCmd(DevContainersConfiguration.COMMAND.toArray(String[]::new))
                .withEntrypoint(ENTRYPOINT.toArray(String[]::new))
                .withEnv(environment(DevContainersConfiguration.ENVIRONMENT));
        String imageId = IMAGE_ID;
        final InspectImageResponse image = new InspectImageResponse()
                .withId(IMAGE_ID)
                .withRepoDigests(List.of(pinned()))
                .withConfig(new ContainerConfig().withEnv(IMAGE_ENV.toArray(String[]::new))
                        .withEntrypoint(ENTRYPOINT.toArray(String[]::new)));

        boolean madeAsKept() {
            InspectContainerResponse container = mock(InspectContainerResponse.class);
            when(container.getMounts()).thenReturn(List.of(new InspectContainerResponse.Mount().withName(VOLUME)
                    .withDestination(new Volume(DevContainersConfiguration.DATA_FOLDER))));
            when(container.getHostConfig()).thenReturn(host);
            when(container.getConfig()).thenReturn(config);
            when(container.getImageId()).thenReturn(imageId);
            return DevContainersConfiguration.madeAsKept(container, image, VOLUME);
        }
    }

    /** The image's environment with {@code more} after it. */
    private static String[] environment(List<String> more) {
        List<String> all = new ArrayList<>(IMAGE_ENV);
        all.addAll(more);
        return all.toArray(String[]::new);
    }

    /** The pinned image as Docker lists it among an image's digests. */
    private static String pinned() {
        return "postgres@" + TestcontainersConfiguration.POSTGRES.getVersionPart();
    }

    @Test
    void aContainerAsTheConfigurationMakesItIsStartedAgain() {
        assertThat(new Made().madeAsKept()).isTrue();
    }

    /** Its environment in another order, or with the image's default IPC mode spelled otherwise, is still the same. */
    @Test
    void theOrderOfItsEnvironmentAndTheIpcModeDockerGivesEveryContainerDoNotMatter() {
        Made made = new Made();
        List<String> reversed = new ArrayList<>(List.of(environment(DevContainersConfiguration.ENVIRONMENT)));
        Collections.reverse(reversed);
        made.config.withEnv(reversed.toArray(String[]::new));
        made.host.withIpcMode("shareable");

        assertThat(made.madeAsKept()).isTrue();
    }

    static Stream<Arguments> madeOtherwise() {
        return Stream.of(
                Arguments.of("a capability added", (Consumer<Made>) made -> made.host.withCapAdd(Capability.SYS_ADMIN)),
                Arguments.of("a device", (Consumer<Made>) made -> made.host.withDevices(new Device("rwm", "/dev/sda", "/dev/sda"))),
                Arguments.of("the host's processes", (Consumer<Made>) made -> made.host.withPidMode("host")),
                Arguments.of("another container's processes",
                        (Consumer<Made>) made -> made.host.withPidMode("container:other")),
                Arguments.of("the host's IPC", (Consumer<Made>) made -> made.host.withIpcMode("host")),
                Arguments.of("another container's IPC",
                        (Consumer<Made>) made -> made.host.withIpcMode("container:other")),
                Arguments.of("a security option",
                        (Consumer<Made>) made -> made.host.withSecurityOpts(List.of("seccomp=unconfined"))),
                Arguments.of("a tmpfs mount", (Consumer<Made>) made -> made.host.withTmpFs(Map.of("/run", "exec"))),
                Arguments.of("another command",
                        (Consumer<Made>) made -> made.config.withCmd(new String[] {"sh", "-c", "postgres"})),
                Arguments.of("no command", (Consumer<Made>) made -> made.config.withCmd((String[]) null)),
                Arguments.of("another entrypoint",
                        (Consumer<Made>) made -> made.config.withEntrypoint(new String[] {"/bin/sh"})),
                Arguments.of("an environment variable more", (Consumer<Made>) made -> made.config.withEnv(
                        environment(append(DevContainersConfiguration.ENVIRONMENT, "LD_PRELOAD=/tmp/x.so")))),
                Arguments.of("an environment variable changed", (Consumer<Made>) made -> made.config.withEnv(
                        environment(List.of("POSTGRES_DB=test", "POSTGRES_USER=test",
                                "POSTGRES_PASSWORD=other")))),
                Arguments.of("an image variable changed", (Consumer<Made>) made -> made.config.withEnv(
                        append(DevContainersConfiguration.ENVIRONMENT, "PATH=/tmp", "PG_MAJOR=18")
                                .toArray(String[]::new))),
                Arguments.of("an image variable missing", (Consumer<Made>) made -> made.config.withEnv(
                        append(DevContainersConfiguration.ENVIRONMENT, "PG_MAJOR=18").toArray(String[]::new))),
                Arguments.of("an image by its tag", (Consumer<Made>) made -> made.image.withRepoDigests(
                        List.of("postgres@sha256:77f585114c32fbca283dc835b0596f4e52b51b4c6662d7810b2f4084f60a1873"))),
                Arguments.of("an image with no digest", (Consumer<Made>) made -> made.image.withRepoDigests(null)),
                Arguments.of("another image than the one described",
                        (Consumer<Made>) made -> made.imageId = "sha256:0ther"),
                Arguments.of("no command, entrypoint or environment", (Consumer<Made>) made -> made.config
                        .withCmd((String[]) null).withEntrypoint((String[]) null).withEnv((String[]) null)));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("madeOtherwise")
    void aContainerMadeOtherwiseIsNeverStarted(String how, Consumer<Made> change) {
        Made made = new Made();
        change.accept(made);

        assertThat(made.madeAsKept()).as(how).isFalse();
    }

    private static List<String> append(List<String> list, String... more) {
        List<String> all = new ArrayList<>(list);
        all.addAll(List.of(more));
        return all;
    }
}
