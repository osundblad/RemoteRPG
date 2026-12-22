package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.DockerClient;
import com.github.dockerjava.api.command.CreateContainerCmd;
import com.github.dockerjava.api.model.Container;
import com.github.dockerjava.api.model.ContainerPort;
import com.github.dockerjava.api.model.Bind;
import com.github.dockerjava.api.model.ExposedPort;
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
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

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
     * Production's image by its tag, not by the digest the tests pin ({@link TestcontainersConfiguration}):
     * Testcontainers finds the kept container by how it was made, its image's name too, so a new name would start a
     * second container on the same volume while the first one may still be running: the name is part of
     * {@link #SETTINGS}, and the start is refused until that one is removed.
     */
    static final DockerImageName IMAGE = DockerImageName.parse("postgres:18-alpine");

    /** The port Postgres listens on inside its container. */
    static final int POSTGRES_PORT = 5432;

    /** The label that tells how the container was made ({@link #SETTINGS}), read by {@link #refuseOtherContainers}. */
    static final String SETTINGS_LABEL = "se.eris.rrpg.dev-db";

    /**
     * How this configuration makes the container: its image and where its port is published, after a number to raise
     * with any other change to how it is made (its volume, its modifier, its labels). Testcontainers would not use a
     * container made otherwise again, so the start is refused while one runs (see {@link #refuseOtherContainers}); a
     * change that misses the number still meets {@link #CONTAINER_NAME}. 2: the container got that name.
     */
    static final String SETTINGS = "2 " + IMAGE.asCanonicalNameString() + " on 127.0.0.1";

    /**
     * The container's one name: Docker makes no second container of a name while the first exists, so a backend that
     * would make the container otherwise than the kept one (another branch, an upgrade of Testcontainers that writes
     * the create command differently, two backends starting at once) fails to start instead of opening the same data
     * beside it. Remove the container it names (the data stays in the volume) and start again.
     */
    static final String CONTAINER_NAME = "rrpg-dev-postgres";

    /** A container running on the data volume: its id, its label {@link #SETTINGS_LABEL} and its port's addresses. */
    record Running(String id, @Nullable String settings, List<String> addresses) {
    }

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        refuseOtherContainers(runningOnVolume(DockerClientFactory.instance().client(), VOLUME));
        return new PostgreSQLContainer(IMAGE)
                .withReuse(true)
                .withLabel(SETTINGS_LABEL, SETTINGS)
                .withCreateContainerCmdModifier(cmd -> {
                    cmd.withName(CONTAINER_NAME);
                    cmd.getHostConfig().withBinds(new Bind(VOLUME, new Volume("/var/lib/postgresql")));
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
