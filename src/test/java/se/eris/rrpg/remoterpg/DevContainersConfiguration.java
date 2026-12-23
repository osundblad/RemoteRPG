package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.DockerClient;
import com.github.dockerjava.api.command.CreateContainerCmd;
import com.github.dockerjava.api.command.InspectContainerResponse;
import com.github.dockerjava.api.command.InspectImageResponse;
import com.github.dockerjava.api.exception.NotModifiedException;
import com.github.dockerjava.api.model.Container;
import com.github.dockerjava.api.model.ContainerPort;
import com.github.dockerjava.api.model.Bind;
import com.github.dockerjava.api.model.ContainerConfig;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.HostConfig;
import com.github.dockerjava.api.model.PortBinding;
import com.github.dockerjava.api.model.Ports;
import com.github.dockerjava.api.model.Volume;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * The database of {@link TestRemoteRpgApplication}: a Postgres container that is kept between runs (Testcontainers
 * reuse, {@code testcontainers.reuse.enable=true} in {@code ~/.testcontainers.properties}) with its data in the Docker
 * volume {@value #VOLUME}, so it also survives a new container. At every start the campaigns and table projects whose
 * names do not start with {@code rrpg.dev.keep-prefix} ("stable" unless set, ignoring case) are deleted, so only
 * those are kept. Remove the volume ({@code docker volume rm rrpg-dev-db}, with the container stopped) to start over.
 * <p>
 * The tests use {@link TestcontainersConfiguration}: a new, empty database every run.
 */
@TestConfiguration(proxyBeanMethods = false)
class DevContainersConfiguration {

    static final String VOLUME = "rrpg-dev-db";

    /**
     * Production's image pinned to the digest the tests use ({@link TestcontainersConfiguration#POSTGRES}), so a
     * stopped container is started again only when it runs that very image ({@link #madeAsKept}). Testcontainers
     * finds the kept container by how it was made, its image's name too, so a new digest would start a second
     * container on the same volume while the first one may still be running: the name is part of {@link #SETTINGS},
     * and the start is refused until that one is removed.
     */
    static final DockerImageName IMAGE = TestcontainersConfiguration.POSTGRES;

    /** The command the container runs Postgres with (Testcontainers' own for Postgres: no syncing to disk). */
    static final List<String> COMMAND = List.of("postgres", "-c", "fsync=off");

    /**
     * The environment the container is made with, beside the image's own: the database, user and password
     * Testcontainers gives Postgres unless told otherwise.
     */
    static final List<String> ENVIRONMENT = List.of("POSTGRES_DB=test", "POSTGRES_USER=test",
            "POSTGRES_PASSWORD=test");

    /** The port Postgres listens on inside its container. */
    static final int POSTGRES_PORT = 5432;

    /** The label that tells how the container was made ({@link #SETTINGS}), read by {@link #refuseOtherContainers}. */
    static final String SETTINGS_LABEL = "se.eris.rrpg.dev-db";

    /**
     * How this configuration makes the container: its image and where its port is published, after a number to raise
     * with any other change to how it is made (its volume, its modifier, its labels). Testcontainers would not use a
     * container made otherwise again, so the start is refused while one runs (see {@link #refuseOtherContainers}); a
     * change that misses the number still meets {@link #CONTAINER_NAME}. 2: the container got that name. 3: the image
     * pinned to its digest.
     */
    static final String SETTINGS = "3 " + IMAGE.asCanonicalNameString() + " on 127.0.0.1";

    /**
     * The container's one name: Docker makes no second container of a name while the first exists, so a backend that
     * would make the container otherwise than the kept one (another branch, an upgrade of Testcontainers that writes
     * the create command differently, two backends starting at once) fails to start instead of opening the same data
     * beside it. Remove the container it names (the data stays in the volume) and start again. One left stopped by a
     * restart of Docker or the computer is started again first ({@link #startKept}).
     */
    static final String CONTAINER_NAME = "rrpg-dev-postgres";
    /** Where the image keeps Postgres's data, which the volume is mounted as. */
    static final String DATA_FOLDER = "/var/lib/postgresql";

    /** A container running on the data volume: its id, its label {@link #SETTINGS_LABEL} and its port's addresses. */
    record Running(String id, @Nullable String settings, List<String> addresses) {
    }

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        DockerClient docker = DockerClientFactory.instance().client();
        startKept(docker, CONTAINER_NAME, VOLUME);
        return new PostgreSQLContainer(IMAGE)
                .withCommand(String.join(" ", COMMAND))
                .withReuse(true)
                .withLabel(SETTINGS_LABEL, SETTINGS)
                .withCreateContainerCmdModifier(cmd -> {
                    cmd.withName(CONTAINER_NAME);
                    cmd.getHostConfig().withBinds(new Bind(VOLUME, new Volume(DATA_FOLDER)));
                    onThisMachineOnly(cmd);
                })
                // Postgres logs "ready" twice when it sets up an empty volume but once on a kept one; the port opens
                // only when it is really ready either way
                .waitingFor(Wait.forListeningPort().withStartupTimeout(Duration.ofMinutes(1)));
    }

    /**
     * Publishes the database's port on this computer's loopback address alone, as the backend listens there too
     * (README, "Development"): Docker would otherwise publish it on every network interface, where another device on
     * the network could sign in with the container's default user. Testcontainers finds the container it keeps by
     * how it was made, so one made before this rule is not used again: {@link #refuseOtherContainers} stops the start
     * while it still runs, rather than letting a second Postgres open the same data.
     */
    static void onThisMachineOnly(CreateContainerCmd cmd) {
        cmd.getHostConfig()
                .withPublishAllPorts(false)
                .withPortBindings(new PortBinding(Ports.Binding.bindIp("127.0.0.1"), ExposedPort.tcp(POSTGRES_PORT)));
    }

    /**
     * Readies the kept container: {@link #refuseOtherContainers} first, so nothing is started beside a container made
     * otherwise that runs on the volume; then {@link #startIfStopped}, which looks at the stopped container before it
     * starts it; then the guard again, which stops the container just started should it still turn out to be one the
     * guard refuses or one that does not hold the volume.
     *
     * @throws IllegalStateException when a container this configuration would not make runs on the volume, or the
     *                               kept one is not as this configuration makes it
     */
    static void startKept(DockerClient docker, String name, String volume) {
        refuseOtherContainers(runningOnVolume(docker, volume));
        String started = startIfStopped(docker, name, volume);
        try {
            List<Running> running = runningOnVolume(docker, volume);
            refuseOtherContainers(running);
            if (started != null && running.stream().noneMatch(container -> container.id().equals(started))) {
                throw new IllegalStateException("The container " + name + " does not hold the volume " + volume
                        + ", so this backend would not use it again. Stop every development backend, then remove it "
                        + "with: docker rm -f " + started + " (the data stays in the volume)");
            }
        } catch (RuntimeException refused) {
            // a refusal, or Docker failing on the way: either way the container just started is not left running
            if (started != null) {
                try {
                    docker.stopContainerCmd(started).exec();
                } catch (RuntimeException notStopped) {
                    refused.addSuppressed(notStopped);
                }
            }
            throw refused;
        }
    }

    /**
     * Starts the container of that name again when it was made as this configuration makes it ({@link #SETTINGS}) and
     * a restart of Docker or the computer left it stopped: Testcontainers uses only a running container again, and
     * would otherwise try to make a new one under the name, which Docker refuses. One with another label stays stopped,
     * and the start fails on its name as before. One with today's label is looked at first, as the label is only a
     * claim: it is started only when it is made as this configuration makes it ({@link #madeAsKept}: the pinned image,
     * the volume as its data folder, its port on {@code 127.0.0.1} alone, nothing more allowed than Postgres needs).
     *
     * @return the id of the container it started, or {@code null} when it started none
     * @throws IllegalStateException when the stopped container has today's label but is not made so
     */
    static @Nullable String startIfStopped(DockerClient docker, String name, String volume) {
        for (Container container : docker.listContainersCmd().withShowAll(true).withNameFilter(List.of(name)).exec()) {
            // The filter matches names that contain this one, Docker's names start with a slash
            boolean named = Arrays.asList(Objects.requireNonNullElse(container.getNames(), new String[0]))
                    .contains("/" + name);
            Map<String, String> labels = Objects.requireNonNullElse(container.getLabels(), Map.of());
            if (named && !"running".equals(container.getState()) && SETTINGS.equals(labels.get(SETTINGS_LABEL))) {
                InspectContainerResponse inspected = docker.inspectContainerCmd(container.getId()).exec();
                if (!madeAsKept(inspected, docker.inspectImageCmd(inspected.getImageId()).exec(), volume)) {
                    throw new IllegalStateException("The stopped container " + name + " is not as this backend makes "
                            + "it (the pinned image, the volume " + volume + " as its data, its port on 127.0.0.1 "
                            + "alone, nothing more allowed than Postgres needs), so it is not started. Remove it with: "
                            + "docker rm " + container.getId() + " (the data stays in the volume)");
                }
                try {
                    docker.startContainerCmd(container.getId()).exec();
                    return container.getId();
                } catch (NotModifiedException startedMeanwhile) {
                    // another backend starting at the same moment started it
                }
            }
        }
        return null;
    }

    /**
     * Whether the container is as this configuration makes it: it holds the volume as its data folder and nothing else,
     * publishes Postgres on 127.0.0.1 alone, and runs on a network of its own (on the host's network it would listen
     * on every address whatever it publishes), not privileged ({@link #onThisMachine}); and it runs the pinned image
     * with its own entrypoint, {@link #COMMAND} and the image's environment with {@link #ENVIRONMENT}, with nothing
     * more allowed than Docker gives every container ({@link #confined}). {@code image} is Docker's description of the
     * image the container runs.
     */
    static boolean madeAsKept(InspectContainerResponse container, InspectImageResponse image, String volume) {
        return onThisMachine(container, volume) && runsAsMade(container, image) && confined(container.getHostConfig());
    }

    /** Whether the container holds the volume as its data folder alone and publishes Postgres on 127.0.0.1 alone. */
    private static boolean onThisMachine(InspectContainerResponse container, String volume) {
        List<InspectContainerResponse.Mount> mounts = Objects.requireNonNullElse(container.getMounts(), List.of());
        boolean holdsVolume = !mounts.isEmpty() && mounts.stream().allMatch(mount -> volume.equals(mount.getName())
                && mount.getDestination() != null && DATA_FOLDER.equals(mount.getDestination().getPath()));
        HostConfig host = container.getHostConfig();
        Map<ExposedPort, Ports.Binding[]> bindings = host == null || host.getPortBindings() == null ? Map.of()
                : host.getPortBindings().getBindings();
        boolean loopbackOnly = host != null && !Boolean.TRUE.equals(host.getPublishAllPorts()) && !bindings.isEmpty()
                && !"host".equals(host.getNetworkMode()) && !Boolean.TRUE.equals(host.getPrivileged())
                && bindings.values().stream().allMatch(published -> published != null && published.length > 0
                        && Arrays.stream(published).allMatch(binding -> "127.0.0.1".equals(binding.getHostIp())));
        return holdsVolume && loopbackOnly;
    }

    /**
     * Whether the container runs the pinned image ({@link #IMAGE}, by the digest Docker keeps for the image it runs)
     * with the image's entrypoint, {@link #COMMAND}, and the image's environment with {@link #ENVIRONMENT} and nothing
     * else.
     */
    private static boolean runsAsMade(InspectContainerResponse container, InspectImageResponse image) {
        String pinned = IMAGE.getRepository() + "@" + IMAGE.getVersionPart();
        ContainerConfig config = container.getConfig();
        ContainerConfig imageConfig = image.getConfig();
        if (config == null || imageConfig == null || container.getImageId() == null
                || !container.getImageId().equals(image.getId())
                || !Objects.requireNonNullElse(image.getRepoDigests(), List.of()).contains(pinned)) {
            return false;
        }
        Set<String> environment = new HashSet<>(listed(imageConfig.getEnv()));
        environment.addAll(ENVIRONMENT);
        return COMMAND.equals(listed(config.getCmd()))
                && listed(imageConfig.getEntrypoint()).equals(listed(config.getEntrypoint()))
                && environment.equals(new HashSet<>(listed(config.getEnv())));
    }

    /**
     * Whether the container is given nothing beyond what Docker gives every container: no capability added, no device,
     * neither the host's processes nor another's (pid and IPC mode), no security options (which can turn the
     * confinement off) and no tmpfs mounts.
     */
    private static boolean confined(@Nullable HostConfig host) {
        return host != null && listed(host.getCapAdd()).isEmpty() && listed(host.getDevices()).isEmpty()
                && ownNamespace(host.getPidMode()) && ownNamespace(host.getIpcMode())
                && Objects.requireNonNullElse(host.getSecurityOpts(), List.of()).isEmpty()
                && Objects.requireNonNullElse(host.getTmpFs(), Map.of()).isEmpty();
    }

    /** A pid or IPC mode that keeps the container's own: not the host's, nor another container's. */
    private static boolean ownNamespace(@Nullable String mode) {
        return mode == null || !mode.equals("host") && !mode.startsWith("container:");
    }

    /** The array as a list, empty for none. */
    private static <T> List<T> listed(T @Nullable [] values) {
        return values == null ? List.of() : Arrays.asList(values);
    }

    /**
     * The containers running with {@code volume} mounted, by id, each with its label {@link #SETTINGS_LABEL} and the
     * host addresses its Postgres port is published on (none when it is not published).
     */
    static List<Running> runningOnVolume(DockerClient docker, String volume) {
        List<Running> running = new ArrayList<>();
        for (Container container : docker.listContainersCmd().withVolumeFilter(List.of(volume)).exec()) {
            ContainerPort[] ports = Objects.requireNonNullElse(container.getPorts(), new ContainerPort[0]);
            Map<String, String> labels = Objects.requireNonNullElse(container.getLabels(), Map.of());
            running.add(new Running(container.getId(), labels.get(SETTINGS_LABEL), Arrays.stream(ports)
                    .filter(port -> Objects.equals(port.getPrivatePort(), POSTGRES_PORT) && port.getIp() != null)
                    .map(ContainerPort::getIp).toList()));
        }
        running.sort(Comparator.comparing(Running::id));
        return running;
    }

    /**
     * Stops the start while a container that this configuration would not make runs on the data volume: one without
     * today's {@link #SETTINGS} (made before them, by another branch, or with another image), or published anywhere
     * but on {@code 127.0.0.1} alone. Testcontainers would not use it again but make a new one beside it, and two
     * Postgres servers on one data folder spoil it (each runs as the first process of its own container, so neither
     * sees that the other holds the folder). The message names the containers to remove; the data stays in the volume.
     */
    static void refuseOtherContainers(List<Running> running) {
        List<String> others = running.stream()
                .filter(container -> !SETTINGS.equals(container.settings()) || container.addresses().isEmpty()
                        || !container.addresses().stream().allMatch("127.0.0.1"::equals))
                .map(Running::id).toList();
        if (!others.isEmpty()) {
            throw new IllegalStateException("A database container this backend would not use again runs on the volume "
                    + VOLUME + ", and a second one there would spoil its data. Stop every development backend, then "
                    + "remove it with: docker rm -f " + String.join(" ", others) + " (the data stays in the volume)");
        }
    }

    @Bean
    StableDataKeeper stableDataKeeper(GameSessionRepository sessions, GeneratorProjectRepository projects,
                                      SessionService sessionService, GeneratorService generator,
                                      @Value("${rrpg.dev.keep-prefix:stable}") String prefix) {
        return new StableDataKeeper(sessions, projects, sessionService, generator, prefix);
    }

    /** Deletes, when the application is ready, the campaigns and table projects not named with the prefix. */
    static class StableDataKeeper {

        private static final Logger LOG = LoggerFactory.getLogger(StableDataKeeper.class);

        private final GameSessionRepository sessions;
        private final GeneratorProjectRepository projects;
        private final SessionService sessionService;
        private final GeneratorService generator;
        private final String prefix;

        StableDataKeeper(GameSessionRepository sessions, GeneratorProjectRepository projects,
                         SessionService sessionService, GeneratorService generator, String prefix) {
            this.sessions = sessions;
            this.projects = projects;
            this.sessionService = sessionService;
            this.generator = generator;
            this.prefix = prefix.strip().toLowerCase(Locale.ROOT);
        }

        @EventListener(ApplicationReadyEvent.class)
        public void deleteAllButStable() {
            List<GameSession> doomedCampaigns = sessions.findAll().stream()
                    .filter(s -> !kept(s.getName()))
                    .toList();
            doomedCampaigns.forEach(s -> sessionService.deleteCampaign(s.getId()));
            List<GeneratorProject> doomedProjects = projects.findAll().stream()
                    .filter(p -> !kept(p.getName()))
                    .toList();
            doomedProjects.forEach(p -> generator.deleteProject(p.getId()));
            LOG.info("Kept the campaigns and table projects named \"{}...\"; deleted {} campaigns and {} projects. "
                            + "Kept: {} campaigns, {} projects.", prefix, doomedCampaigns.size(), doomedProjects.size(),
                    sessions.count(), projects.count());
        }

        boolean kept(String name) {
            return name != null && name.strip().toLowerCase(Locale.ROOT).startsWith(prefix);
        }
    }
}
