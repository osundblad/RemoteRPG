package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.output.OutputFrame.OutputType;
import org.testcontainers.containers.startupcheck.OneShotStartupCheckStrategy;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.utility.MountableFile;
import org.yaml.snakeyaml.Yaml;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * How long production keeps its logs, as the terms of use (TERMS.md) say: Caddy's access log, with the visitors' IP
 * addresses, is a new file each day, deleted 14 days later, in a volume of its own; and Docker keeps only the last few
 * megabytes of each container's own output. The Caddyfile is read by the Caddy image docker-compose.yaml pins, as
 * production reads it.
 */
@Tag(TestTags.DOCKER)
class LogRetentionTests {

    private static final long DAY_IN_NANOS = Duration.ofDays(1).toNanos();
    private static final String ACCESS_LOG_DIRECTORY = "/var/log/caddy";

    @Test
    void theAccessLogIsANewFileEachDay_deletedAfter14Days_withoutWhatLetsSomeoneIn() throws IOException {
        JsonNode logs = adaptedCaddyfile().path("logging").path("logs");
        JsonNode access = logs.path("log0");

        // The site's access log, and nothing of it in Caddy's own output (docker compose logs)
        assertThat(access.path("include").get(0).asString()).startsWith("http.log.access");
        assertThat(logs.path("default").path("exclude").get(0).asString())
                .isEqualTo(access.path("include").get(0).asString());
        JsonNode writer = access.path("writer");
        assertThat(writer.path("output").asString()).isEqualTo("file");
        assertThat(writer.path("filename").asString()).isEqualTo(ACCESS_LOG_DIRECTORY + "/access.log");
        assertThat(writer.path("roll_interval").asLong()).isEqualTo(DAY_IN_NANOS);
        assertThat(writer.path("roll_keep_days").asInt()).isEqualTo(14);
        // The number of files kept never deletes one before its days are up
        assertThat(writer.path("roll_keep").asInt()).isGreaterThan(14);

        JsonNode fields = access.path("encoder").path("fields");
        assertThat(fields.path("request>uri").path("actions").findValuesAsString("parameter"))
                .containsExactlyInAnyOrder("key", "code", "state");
        assertThat(fields.path("request>headers>X-Xsrf-Token").path("filter").asString()).isEqualTo("delete");
    }

    @Test
    void everyContainersOwnOutputIsCapped_andTheAccessLogHasAVolumeOfItsOwn() throws IOException {
        Map<String, Object> compose = compose();
        Map<String, Map<String, Object>> services = map(compose.get("services"));

        assertThat(services).isNotEmpty().allSatisfy((name, service) -> {
            Map<String, Object> logging = map(service.get("logging"));
            assertThat(logging).as(name).containsEntry("driver", "json-file");
            assertThat(map(logging.get("options"))).as(name).containsEntry("max-size", "10m")
                    .containsEntry("max-file", "3");
        });
        @SuppressWarnings("unchecked")
        List<String> volumes = (List<String>) services.get("caddy").get("volumes");
        assertThat(volumes).contains("caddy-logs:" + ACCESS_LOG_DIRECTORY);
        assertThat(map(compose.get("volumes"))).containsKey("caddy-logs");
    }

    /** The Caddyfile as the pinned Caddy reads it, in its JSON form. */
    static JsonNode adaptedCaddyfile() throws IOException {
        Map<String, Map<String, Object>> services = map(compose().get("services"));
        String image = (String) services.get("caddy").get("image");
        try (GenericContainer<?> caddy = new GenericContainer<>(DockerImageName.parse(image))
                .withEnv("DOMAIN", "localhost")
                .withCopyFileToContainer(MountableFile.forHostPath("Caddyfile"), "/etc/caddy/Caddyfile")
                .withCommand("caddy", "adapt", "--config", "/etc/caddy/Caddyfile")
                .withStartupCheckStrategy(new OneShotStartupCheckStrategy().withTimeout(Duration.ofMinutes(1)))) {
            caddy.start();
            return JsonMapper.builder().build().readTree(caddy.getLogs(OutputType.STDOUT));
        }
    }

    private static Map<String, Object> compose() throws IOException {
        return new Yaml().load(Files.readString(Path.of("docker-compose.yaml")));
    }

    @SuppressWarnings("unchecked")
    private static <T> Map<String, T> map(Object value) {
        return (Map<String, T>) value;
    }
}
