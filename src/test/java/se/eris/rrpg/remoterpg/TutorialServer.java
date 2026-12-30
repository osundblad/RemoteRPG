package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * A server for the tutorial campaign (src/test/resources/tutorial): the app on its own fresh Postgres, as the tests
 * have it, on port 18299, open to guests (hosting needs no sign-in), so the campaign can be imported, photographed for
 * the help and changed. It runs until {@code target/tutorial/stop} exists. With the {@code dev-sign-in} profile, which
 * generate.sh turns on for the picture of the People box alone, hosting needs a sign-in and the made-up users can sign
 * in, from this machine only ({@link DevSignInConfiguration}).
 * <p>
 * Not a test: its name matches none of Surefire's patterns, so {@code ./mvnw test} leaves it out, and it runs only
 * when {@code RRPG_TUTORIAL_SERVER=1} is set, so a runner that ignores those patterns (the IDE running every test in
 * a folder) skips it rather than waiting forever. The tutorial's generate.sh starts it with that variable and
 * {@code -Dtest=TutorialServer}.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.DEFINED_PORT, properties = "server.port=18299")
@Import({TestcontainersConfiguration.class, DevSignInConfiguration.class})
@EnabledIfEnvironmentVariable(named = "RRPG_TUTORIAL_SERVER", matches = "1")
class TutorialServer {

    /** Where the stop file is, from the project's folder (the tests' working directory). */
    static final Path STOP = Path.of("target", "tutorial", "stop");

    @Test
    void serve() throws InterruptedException {
        while (!Files.exists(STOP)) {
            Thread.sleep(500);
        }
    }
}
