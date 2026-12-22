package se.eris.rrpg.remoterpg;

import com.github.dockerjava.api.command.CreateContainerCmd;
import com.github.dockerjava.api.model.Bind;
import com.github.dockerjava.api.model.ExposedPort;
import com.github.dockerjava.api.model.PortBinding;
import com.github.dockerjava.api.model.Ports;
import com.github.dockerjava.api.model.Volume;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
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
import java.util.List;
import java.util.Locale;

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
     * second container on the same volume while the first one may still be running.
     */
    static final DockerImageName IMAGE = DockerImageName.parse("postgres:18-alpine");

    /** The port Postgres listens on inside its container. */
    static final int POSTGRES_PORT = 5432;

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(IMAGE)
                .withReuse(true)
                .withCreateContainerCmdModifier(cmd -> {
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
     * the network could sign in with the container's default user. A container made before this rule was kept by
     * Testcontainers under its old settings: stop it once, with no development backend running, so that the next start
     * makes a new one on the same volume.
     */
    static void onThisMachineOnly(CreateContainerCmd cmd) {
        cmd.getHostConfig()
                .withPublishAllPorts(false)
                .withPortBindings(new PortBinding(Ports.Binding.bindIp("127.0.0.1"), ExposedPort.tcp(POSTGRES_PORT)));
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
