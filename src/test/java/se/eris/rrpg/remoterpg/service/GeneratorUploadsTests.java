package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.TableJson;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;

/** What an upload of tables and forms may hold, all its files and ZIPs together, as it is kept until all are read. */
class GeneratorUploadsTests {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String TOO_MUCH = ": the table files hold too much to be read at once";

    private final GeneratorUploads uploads = new GeneratorUploads(JSON, Json5.reader(JSON));
    private final List<String> errors = new ArrayList<>();

    private GeneratorUploads.Found read(Map<String, byte[]> files) {
        return uploads.read(files, Map.of(), errors);
    }

    /** A table of so many rows without anything in them. */
    private static byte[] table(int rows) {
        return ("{\"entries\":[" + "{},".repeat(rows - 1) + "{}]}").getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] zip(Map<String, byte[]> files) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (Map.Entry<String, byte[]> file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue());
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    @Test
    void aTableOfMoreRowsThanCanBeReadIsLeftOut() {
        GeneratorUploads.Found found = read(Map.of("Many.json", table(1_000_001)));

        assertThat(found.tables).isEmpty();
        assertThat(found.toFix).isEmpty();
        assertThat(errors).containsExactly("Many.json" + TOO_MUCH);
    }

    @Test
    void theTablesOfAllFilesCountTogether() throws IOException {
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("one.zip", zip(Map.of("One.json", table(600_000))));
        files.put("two.zip", zip(Map.of("Two.json", table(600_000))));
        files.put("Three.json", table(1));

        GeneratorUploads.Found found = read(files);

        assertThat(found.tables).containsOnlyKeys("One");
        assertThat(errors).containsExactly("Two.json" + TOO_MUCH, "Three.json" + TOO_MUCH);
    }

    @Test
    void whatTheZipFilesUnpackToCountsTogether() throws IOException {
        Map<String, byte[]> forms = new LinkedHashMap<>();
        byte[] form = new byte[GeneratorUploads.MAX_FILE_BYTES];
        for (int i = 0; i < 6; i++) {
            forms.put("form " + i + ".txt", form);
        }
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("one.zip", zip(forms));
        files.put("two.zip", zip(forms));

        read(files);

        assertThat(errors).filteredOn(e -> e.startsWith("form ")).hasSize(10);
        assertThat(errors).last().isEqualTo(
                "two.zip: larger than 50 MB unpacked, with the other ZIP files; the rest was not read");
    }

    @Test
    void numbersInATableCountAsTheTextsTheyAreReadAs() {
        Map<String, byte[]> files = new LinkedHashMap<>();
        for (int i = 1; i <= 4; i++) {
            files.put("Table" + i + ".json", ("{\"entries\":[{\"parameters\":[" + "1,".repeat(1_600_000) + "1]}]}")
                    .getBytes(StandardCharsets.UTF_8));
        }

        GeneratorUploads.Found found = read(files);

        assertThat(found.tables).containsOnlyKeys("Table1", "Table2", "Table3");
        assertThat(errors).containsExactly("Table4.json" + TOO_MUCH);
    }

    @Test
    void aTableToFixIsWrittenAsLongAsItMayBeKept() {
        TableJson small = read(Map.of("Small.json", table(3))).tables.get("Small");
        assertThat(uploads.textToFix(small)).isEqualTo(JSON.writerWithDefaultPrettyPrinter().writeValueAsString(small));
    }

    /** Indented, this one would be hundreds of megabytes: writing it whole would take seconds and that much memory. */
    @Test
    void aDeepTableToFixIsNotWrittenFurtherThanItMayBeKept() {
        String deep = "{\"entries\":[{}],\"subTables\":[".repeat(100)
                + new String(table(200_000), StandardCharsets.UTF_8) + "]}".repeat(100);
        TableJson table = read(Map.of("Deep.json", deep.getBytes(StandardCharsets.UTF_8))).tables.get("Deep");
        assertThat(table).isNotNull();

        long before = allocated();
        assertThat(uploads.textToFix(table)).isNull();
        assertThat(allocated() - before).isLessThan(20_000_000);
    }

    private static long allocated() {
        return ((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).getCurrentThreadAllocatedBytes();
    }
}
