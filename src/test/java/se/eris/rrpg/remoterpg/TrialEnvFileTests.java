package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The local trial ({@code .env.dev}) is a Compose project of its own. Without a name of its own it would be the one of a
 * real server started from the same folder, and removing the trial with its data would remove the server's.
 */
class TrialEnvFileTests {

    private static final String PROJECT = "COMPOSE_PROJECT_NAME=";

    @Test
    void theTrialIsAProjectOfItsOwn() throws IOException {
        List<String> projects = Files.readAllLines(Path.of(".env.dev")).stream()
                .filter(line -> line.startsWith(PROJECT)).toList();

        assertThat(projects).containsExactly(PROJECT + "remoterpg-trial");
        assertThat(Files.readAllLines(Path.of(".env.example"))).doesNotContain(projects.getFirst());
    }

    /** Named in the command too: in a checkout whose .env.dev has no name yet, it would be the real server's. */
    @Test
    void theCommandsOfThePageNameTheProject() throws IOException {
        List<String> commands = Files.readAllLines(Path.of("docs", "host.md")).stream()
                .filter(line -> line.startsWith("docker compose") && line.contains(".env.dev")).toList();

        assertThat(commands).hasSize(2)
                .allSatisfy(command -> assertThat(command).startsWith("docker compose -p remoterpg-trial "));
    }
}
