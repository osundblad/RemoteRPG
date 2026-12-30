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
public final class TableMemory {

    /**
     * Starts the measuring. A file of source that {@code java} runs, as a main method among the test classes would
     * keep {@code spring-boot:test-run} from finding the development server's ({@link DevelopmentServerMainTests}).
     */
    private static final String MAIN = "void main(String[] files) throws Exception { "
            + TableMemory.class.getName() + ".print(files); }";

    /** So many of each are held that what the JVM itself takes meanwhile does not matter. */
    private static final int COPIES = 20;

    private TableMemory() {
    }

    /**
     * The bytes that the table in each of the files (its JSON, as stored) takes once read.
     *
     * @param folder where the file that starts the measuring may be written
     */
    static List<Long> measured(Path folder, List<Path> files) throws IOException, InterruptedException {
        Path main = Files.writeString(folder.resolve("Main.java"), MAIN);
        List<String> command = Stream.concat(Stream.of(
                Path.of(System.getProperty("java.home"), "bin", "java").toString(), "-Xmx1g", "-XX:+UseSerialGC",
                "-XX:MarkSweepAlwaysCompactCount=1", // else most collections leave some of the dead, counted as used
                "-cp", System.getProperty("java.class.path"), main.toString()),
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
    public static void print(String[] files) throws IOException {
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
