package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tests run on production's Postgres: the image {@link TestcontainersConfiguration} pins is the one
 * docker-compose.yaml pins for the database and its backups, so a new Postgres in one is a new Postgres in the other.
 */
class PostgresImageTests {

    private static final Pattern IMAGE = Pattern.compile("^\\s*image:\\s*(postgres\\S*)\\s*$", Pattern.MULTILINE);

    @Test
    void theTestsPinTheImageDockerComposePins() throws IOException {
        Matcher images = IMAGE.matcher(Files.readString(Path.of("docker-compose.yaml")));
        List<String> postgres = images.results().map(image -> image.group(1)).toList();

        assertThat(postgres).as("the Postgres images of docker-compose.yaml").isNotEmpty()
                .allSatisfy(image -> assertThat(image).isEqualTo(TestcontainersConfiguration.POSTGRES_PINNED));
    }

    @Test
    void theTestsContainerIsNamedByThatDigest() {
        String pinned = TestcontainersConfiguration.POSTGRES_PINNED;

        assertThat(pinned).matches("postgres:[\\w.-]+@sha256:[0-9a-f]{64}");
        assertThat(TestcontainersConfiguration.POSTGRES.getRepository()).isEqualTo("postgres");
        assertThat(TestcontainersConfiguration.POSTGRES.getVersionPart())
                .isEqualTo(pinned.substring(pinned.indexOf('@') + 1));
    }
}
