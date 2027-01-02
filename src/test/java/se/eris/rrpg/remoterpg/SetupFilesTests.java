package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What the setup instructions ({@code docs/}) and the files they use ({@code .env.dev}, {@code docker-compose.yaml},
 * {@code .gitignore}) promise whoever follows them: the local trial is apart from a real server and reached by its own
 * computer only, and no example opens more than it says.
 */
class SetupFilesTests {

    private static final String PROJECT = "COMPOSE_PROJECT_NAME=";
    private static final Path TRIAL = Path.of(".env.dev");
    private static final Path HOST = Path.of("docs", "host.md");

    @TempDir
    private Path dir;

    /**
     * Without a name of its own the trial would be the project of a real server started from the same folder, and
     * removing the trial with its data would remove the server's.
     */
    @Test
    void theTrialIsAProjectOfItsOwn() throws IOException {
        List<String> projects = lines(TRIAL, PROJECT);

        assertThat(projects).containsExactly(PROJECT + "remoterpg-trial");
        assertThat(Files.readAllLines(Path.of(".env.example"))).doesNotContain(projects.getFirst());
    }

    /** Named in the command too: in a checkout whose .env.dev has no name yet, it would be the real server's. */
    @Test
    void theCommandsOfThePageNameTheProject() throws IOException {
        List<String> commands = lines(HOST, "docker compose").stream()
                .filter(line -> line.contains(".env.dev")).toList();

        assertThat(commands).hasSize(2)
                .allSatisfy(command -> assertThat(command).startsWith("docker compose -p remoterpg-trial "));
    }

    @Test
    void theTrialAndStageAreReachedByTheirOwnComputerOnly() throws IOException {
        assertThat(lines(TRIAL, "PUBLISH_ADDRESS=")).containsExactly("PUBLISH_ADDRESS=127.0.0.1");
        assertThat(lines(Path.of("docs", "stage.md"), "PUBLISH_ADDRESS=")).containsExactly("PUBLISH_ADDRESS=127.0.0.1");
        assertThat(Files.readAllLines(Path.of("docker-compose.yaml"))).map(String::strip)
                .contains("- \"${PUBLISH_ADDRESS:+${PUBLISH_ADDRESS}:}80:80\"",
                        "- \"${PUBLISH_ADDRESS:+${PUBLISH_ADDRESS}:}443:443\"");
    }

    /** Whoever has the address of an example left in would be a superadmin: example.com is nobody's. */
    @Test
    void theSuperadminsOfTheExamplesAreNobody() throws IOException {
        for (Path page : pages()) {
            for (String line : lines(page, "RRPG_SUPERADMINS=")) {
                assertThat(line.replace("'", "")).as(page.toString())
                        .matches("RRPG_SUPERADMINS=(\\.\\.\\.|[^@,]+@example\\.com(,[^@,]+@example\\.com)*)");
            }
        }
    }

    @Test
    void noPageOpensTheAppsPortToTheNetwork() throws IOException {
        for (Path page : pages()) {
            assertThat(Files.readString(page)).as(page.toString()).doesNotContain("\"8080:8080\"");
        }
    }

    /**
     * The page's own file and command, with {@code java} a stand-in that writes what it is given: whatever the password
     * holds, the app starts asking for a sign-in and with the whole password, or not at all.
     */
    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', value = {
            "'plain' | true", "'a&b;c$d \"e' | true", "plain | true", "'it's-long' | false", "it's-long | false",
            "a&b | false", "a$zz | false"})
    void withoutDockerTheAppStartsWithASignInOrNotAtAll(String password, boolean starts) throws Exception {
        String section = Files.readString(HOST).split("## Running without Docker")[1];
        String file = section.split("```\n")[2];
        String command = section.split("```bash\n")[2].split("```")[0];
        assertThat(file).startsWith("DB_URL=").contains("'a-long-password-of-your-own'");
        Files.writeString(dir.resolve(".env.jar"), file.replace("'a-long-password-of-your-own'", password));
        Path java = dir.resolve("java");
        Files.writeString(java, "#!/bin/sh\nprintf '%s\\n' \"$DB_PASSWORD\" \"$@\" > started\n");
        assertThat(java.toFile().setExecutable(true)).isTrue();

        ProcessBuilder shell = new ProcessBuilder("sh", "-c", command).directory(dir.toFile())
                .redirectErrorStream(true).redirectOutput(dir.resolve("output").toFile());
        shell.environment().put("PATH", dir + ":" + shell.environment().get("PATH"));
        shell.start().waitFor();

        Path started = dir.resolve("started");
        assertThat(Files.exists(started)).isEqualTo(starts);
        if (starts) {
            assertThat(Files.readAllLines(started)).startsWith(password.replaceAll("^'|'$", ""))
                    .contains("--spring.profiles.active=prod", "--rrpg.auth.require-sign-in=true",
                            "--server.address=127.0.0.1",
                            "--server.forward-headers-strategy=native", "--server.servlet.session.cookie.secure=true",
                            "--server.servlet.session.cookie.name=__Host-SESSION");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {".env", ".env.prod", ".env.stage", ".env.jar", ".env.prod.bak", ".env.prod~",
            ".env.production", "#.env.prod#", ".#.env.prod", "Copy of .env.prod", "prod.env"})
    void gitIgnoresEveryFileWithSecrets(String file) throws Exception {
        assertThat(ignored(file)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {".env.example", ".env.dev"})
    void gitKeepsTheTemplates(String file) throws Exception {
        assertThat(ignored(file)).isFalse();
    }

    /** What the rules of .gitignore say of a file, tracked or not. */
    private static boolean ignored(String file) throws Exception {
        int status = new ProcessBuilder("git", "check-ignore", "-q", "--no-index", file).start().waitFor();
        assertThat(status).as("git's answer: 0 ignored, 1 not").isIn(0, 1);
        return status == 0;
    }

    private static List<String> lines(Path file, String start) throws IOException {
        return Files.readAllLines(file).stream().filter(line -> line.startsWith(start)).toList();
    }

    private static List<Path> pages() throws IOException {
        try (Stream<Path> docs = Files.list(Path.of("docs"))) {
            return Stream.concat(Stream.of(Path.of(".env.example")),
                            docs.filter(file -> file.toString().endsWith(".md")))
                    .sorted().toList();
        }
    }
}
