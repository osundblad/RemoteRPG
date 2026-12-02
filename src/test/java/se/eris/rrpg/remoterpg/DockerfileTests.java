package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The Docker image builds the browser app from {@code frontend/} and only the other files the Dockerfile copies in
 * beside it: every file the app imports from outside {@code frontend/} (the user guide, the terms of use, the game
 * systems' data) must be one of them, or the image's build fails though the app builds in a checkout (as CI's image
 * job found for TERMS.md).
 */
class DockerfileTests {

    /** A relative import (or a {@code with} import of a text file) in the app's code. */
    private static final Pattern IMPORT = Pattern.compile("from\\s+'(\\.\\.?/[^']+)'");
    /** A COPY of the frontend stage: what it copies from the root of the source, and where to. */
    private static final Pattern COPY = Pattern.compile("^COPY\\s+(\\S+)\\s+/build/(\\S+)\\s*$", Pattern.MULTILINE);

    @Test
    void everyFileTheAppImportsFromOutsideItsFolderIsCopiedIntoTheImagesBuild() throws IOException {
        Path root = Path.of("").toAbsolutePath();
        Path frontend = root.resolve("frontend");
        Set<String> outside = new TreeSet<>();
        try (Stream<Path> files = Files.walk(frontend.resolve("src"))) {
            // The app's own code: the image builds no specs, nor their helpers in src/testing
            for (Path file : files.filter(f -> f.toString().endsWith(".ts") && !f.toString().endsWith(".spec.ts")
                    && !f.startsWith(frontend.resolve("src/testing"))).toList()) {
                IMPORT.matcher(Files.readString(file)).results().forEach(match -> {
                    Path imported = file.getParent().resolve(match.group(1)).normalize();
                    if (!imported.startsWith(frontend)) {
                        outside.add(root.relativize(imported).toString().replace('\\', '/'));
                    }
                });
            }
        }
        List<String> copied = COPY.matcher(Files.readString(root.resolve("Dockerfile"))).results()
                .filter(copy -> copy.group(1).equals(copy.group(2)))
                .map(copy -> copy.group(1))
                .toList();

        assertThat(outside).as("the app imports from outside frontend/").contains("USAGE.md", "TERMS.md")
                .allSatisfy(path -> assertThat(copied).as(path + " is copied into the image's build")
                        .anyMatch(copy -> path.equals(copy) || path.startsWith(copy + "/")));
    }
}
