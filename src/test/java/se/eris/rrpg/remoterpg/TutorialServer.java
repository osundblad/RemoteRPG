package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * A server for the tutorial campaign (src/test/resources/tutorial): the app on its own fresh Postgres, as the tests
 * have it, on port 18299, open to guests (hosting needs no sign-in), so the campaign can be imported, photographed for
 * the help and changed. It runs until {@code target/tutorial/stop} exists.
 * <p>
 * Not a test: its name matches none of Surefire's patterns, so {@code ./mvnw test} leaves it out. The tutorial's
 * generate.sh starts it with {@code -Dtest=TutorialServer}.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.DEFINED_PORT, properties = "server.port=18299")
@Import(TestcontainersConfiguration.class)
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
