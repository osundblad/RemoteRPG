package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.info.BuildProperties;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.AppVersion;

import java.time.Instant;
import java.util.Optional;

/**
 * The build of RemoteRPG that runs, from the build info Maven writes into the jar (META-INF/build-info.properties,
 * see pom.xml): when it was built, and the commit the Dockerfile passes in. Approved users are told it, for their bug
 * reports (see AuthController#status), and nobody else needs it. It is no secret, though: the app's files and its
 * source are public, so anyone can work out roughly which build runs. Whoever runs the server finds it in the log,
 * written once at startup.
 */
@Component
public class AppBuild {

    private static final Logger LOG = LoggerFactory.getLogger(AppBuild.class);
    /** The commit a build names when it was given none: pom.xml's default, as the Dockerfile's. */
    static final String NO_COMMIT = "unknown";

    private final AppVersion version;

    public AppBuild(Optional<BuildProperties> build) {
        this.version = build.map(AppBuild::versionOf).orElse(null);
    }

    private static @Nullable AppVersion versionOf(BuildProperties build) {
        Instant time = build.getTime();
        if (time == null) {
            return null;
        }
        String commit = build.get("commit");
        boolean none = commit == null || commit.isBlank() || commit.strip().equals(NO_COMMIT);
        return new AppVersion(time, none ? null : commit.strip());
    }

    /** The build that runs; empty when the jar has no build info (started from an IDE that leaves Maven out). */
    public @NonNull Optional<AppVersion> version() {
        return Optional.ofNullable(version);
    }

    /** The build that runs, as the log tells it. */
    @NonNull String describe() {
        if (version == null) {
            return "no build info";
        }
        return "built " + version.builtAt()
                + (version.commit() == null ? ", from no known commit" : " from commit " + version.commit());
    }

    @EventListener(ApplicationReadyEvent.class)
    public void logVersion() {
        LOG.info("Version: {}", describe());
    }
}
