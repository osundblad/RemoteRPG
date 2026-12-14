package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.Normalizer;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tests' copies of the bundled systems ({@code src/test/resources/data}) are the files of {@code systems/}, so the
 * tests that check them ({@code GeneratorTests}, {@code bundled-gear.spec.ts}, {@code bundled-sheets.spec.ts}, the
 * bundled derived values) check what is shipped. The copies may hold test data of their own, such as RuneQuest's
 * tables, which {@code systems/} does not have.
 */
class BundledDataCopiesTests {

    private static final Path SYSTEMS = Path.of("systems");
    private static final Path COPIES = Path.of("src", "test", "resources", "data");

    /**
     * The folders and files of a system that are copied in full: what the tests roll, upload and read (the sheets of
     * characters and monsters against the campaign settings).
     */
    private static final Set<String> COPIED = Set.of("tables", "gear", "characters", "monsters",
            "campaign settings.yaml");

    /**
     * Pictures among them, such as the monsters' images: no test reads them, so they need no copy (a copy of each
     * would only double their weight in the repository).
     */
    private static final Pattern PICTURE = Pattern.compile("(?i).+\\.(png|jpe?g|webp|gif|avif)");

    /** The spec that reads each sheet of the characters and monsters against its system's settings. */
    private static final Path SHEETS_SPEC = Path.of("frontend", "src", "app", "core", "bundled-sheets.spec.ts");

    /** The system whose sheets {@link #SHEETS_SPEC} names, by their path from its folder. */
    private static final String SHEETS_SYSTEM = "Drakar & Demoner";

    /** A sheet the spec reads: {@code file: 'monsters/orch.yaml'}. */
    private static final Pattern SPEC_SHEET = Pattern.compile("file: '([^']+)'");

    @Test
    void everyCopyIsTheSameAsItsOriginal() {
        Map<String, Path> originals = files(SYSTEMS);
        Map<String, Path> copies = files(COPIES);
        List<String> compared = copies.keySet().stream().filter(originals::containsKey).toList();

        assertThat(compared).as("files that are in both").isNotEmpty();
        assertThat(compared.stream().filter(file -> !same(originals.get(file), copies.get(file))))
                .as("copies that differ from systems/ (copy the file from systems/ again)")
                .isEmpty();
    }

    @Test
    void everyBundledTableGearSheetAndSettingsFileHasACopy() {
        Map<String, Path> copies = files(COPIES);

        assertThat(files(SYSTEMS).keySet().stream()
                .filter(file -> COPIED.contains(file.split("/")[1]))
                .filter(file -> !PICTURE.matcher(file).matches())
                .filter(file -> !copies.containsKey(file)))
                .as("files of systems/ without a copy in %s", COPIES)
                .isEmpty();
    }

    /**
     * The sheet spec lists its files by hand (each is imported as text), so a sheet added to the characters or
     * monsters without a line there would go unread.
     */
    @Test
    void theSheetsSpecReadsEveryCharacterAndMonsterSheet() throws IOException {
        String spec = Normalizer.normalize(Files.readString(SHEETS_SPEC), Normalizer.Form.NFC);
        Set<String> read = SPEC_SHEET.matcher(spec).results()
                .map(match -> SHEETS_SYSTEM + "/" + match.group(1))
                .collect(Collectors.toCollection(TreeSet::new));
        Set<String> sheets = files(COPIES).keySet().stream()
                .filter(file -> Set.of("characters", "monsters").contains(file.split("/")[1]))
                .collect(Collectors.toCollection(TreeSet::new));

        assertThat(sheets).as("character and monster sheets in %s", COPIES).isNotEmpty();
        assertThat(read)
                .as("the sheet files %s reads (add a new one there, of %s)", SHEETS_SPEC, SHEETS_SYSTEM)
                .isEqualTo(sheets);
    }

    /**
     * The files under {@code root} by their path from it, with {@code /} between the folders. The names are compared
     * in one Unicode form: macOS may store {@code å} as {@code a} and a ring, where git and Linux keep one character.
     * Hidden files, such as macOS's {@code .DS_Store}, are left out.
     */
    private static Map<String, Path> files(Path root) {
        try (Stream<Path> walk = Files.walk(root)) {
            Map<String, Path> files = new TreeMap<>();
            walk.filter(Files::isRegularFile)
                    .filter(file -> !file.getFileName().toString().startsWith("."))
                    .forEach(file -> files.put(Normalizer.normalize(
                            root.relativize(file).toString().replace('\\', '/'), Normalizer.Form.NFC), file));
            return files;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static boolean same(Path original, Path copy) {
        try {
            return Files.mismatch(original, copy) == -1;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
