package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@code ./mvnw spring-boot:test-run}, which starts the development server and the e2e test's, runs the one test class
 * that has a main method, and refuses to start when there are more. No other test starts it so.
 */
class DevelopmentServerMainTests {

    /** With or without modifiers and parameters, as Java 25 takes each. */
    private static final Pattern MAIN = Pattern.compile("^\\s*((public|protected|static|final) )*void main\\(",
            Pattern.MULTILINE);

    @Test
    void onlyTheDevelopmentServerHasAMainMethod() throws IOException {
        try (Stream<Path> sources = Files.walk(Path.of("src/test/java"))) {
            assertThat(sources.filter(source -> source.toString().endsWith(".java"))
                    .filter(source -> MAIN.matcher(read(source)).find()))
                    .extracting(source -> source.getFileName().toString())
                    .containsExactly(TestRemoteRpgApplication.class.getSimpleName() + ".java");
        }
    }

    private static String read(Path source) {
        try {
            return Files.readString(source);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
