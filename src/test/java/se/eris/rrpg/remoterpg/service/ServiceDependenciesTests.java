package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The services do not depend on the WebSocket layer, which sends what they do: what they need of it (who is present,
 * see {@link PresenceTracker}) is an interface of theirs.
 */
class ServiceDependenciesTests {

    private static final Path SERVICES = Path.of("src/main/java/se/eris/rrpg/remoterpg/service");

    @Test
    void noServiceImportsTheWebSocketLayer() throws IOException {
        List<String> imports;
        try (Stream<Path> files = Files.walk(SERVICES)) {
            imports = files.filter(file -> file.toString().endsWith(".java"))
                    .flatMap(file -> {
                        try {
                            return Files.readAllLines(file).stream()
                                    .filter(line -> line.startsWith("import se.eris.rrpg.remoterpg.ws."))
                                    .map(line -> file.getFileName() + ": " + line);
                        } catch (IOException e) {
                            throw new IllegalStateException(e);
                        }
                    })
                    .toList();
        }

        assertThat(SERVICES).isDirectory();
        assertThat(imports).isEmpty();
    }
}
