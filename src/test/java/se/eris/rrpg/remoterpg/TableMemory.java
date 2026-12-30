package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.lang.ref.Reference;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/**
 * Measures the memory that tables take once read, in a JVM that holds little else, so that a full collection takes
 * milliseconds and nothing else takes memory meanwhile.
 */
final class TableMemory {

    /** So many of each are held that what the JVM itself takes meanwhile does not matter. */
    private static final int COPIES = 20;

    private TableMemory() {
    }

    /** The bytes that the table in each of the files (its JSON, as stored) takes once read. */
    static List<Long> measured(List<Path> files) throws IOException, InterruptedException {
        List<String> command = Stream.concat(Stream.of(
                Path.of(System.getProperty("java.home"), "bin", "java").toString(), "-Xmx1g", "-XX:+UseSerialGC",
                "-XX:MarkSweepAlwaysCompactCount=1", // else most collections leave some of the dead, counted as used
                "-cp", System.getProperty("java.class.path"), TableMemory.class.getName()),
                files.stream().map(Path::toString)).toList();
        Process process = new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        List<Long> bytes;
        try (Stream<String> lines = process.inputReader().lines()) {
            bytes = lines.map(Long::valueOf).toList();
        }
        if (process.waitFor() != 0) {
            throw new IllegalStateException("The measuring JVM ended with " + process.exitValue());
        }
        return bytes;
    }

    /** Prints the bytes for each file, a line each. */
    static void main(String[] files) throws IOException {
        JsonMapper json = JsonMapper.builder().build();
        for (String file : files) {
            String stored = Files.readString(Path.of(file));
            taken(json, stored); // loads the classes, whose memory is not the table's
            System.out.println(taken(json, stored) / COPIES);
        }
    }

    private static long taken(JsonMapper json, String stored) {
        List<Table> held = new ArrayList<>(COPIES);
        long before = used();
        for (int i = 0; i < COPIES; i++) {
            held.add(json.readValue(stored, TableJson.class).toModel());
        }
        long taken = used() - before;
        Reference.reachabilityFence(held);
        return taken;
    }

    private static long used() {
        System.gc();
        return Runtime.getRuntime().totalMemory() - Runtime.getRuntime().freeMemory();
    }
}
