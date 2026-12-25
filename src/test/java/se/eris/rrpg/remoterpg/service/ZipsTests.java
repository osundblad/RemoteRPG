package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;


class ZipsTests {

    private static byte[] zip(String... names) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (String name : names) {
                zip.putNextEntry(new ZipEntry(name));
                zip.write(name.getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    @Test
    void opensAZip_readingItFromItsFirstByte() throws IOException {
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(zip("a.txt", "b.txt")))) {
            assertThat(zip.getNextEntry().getName()).isEqualTo("a.txt");
            assertThat(new String(zip.readAllBytes(), StandardCharsets.UTF_8)).isEqualTo("a.txt");
            assertThat(zip.getNextEntry().getName()).isEqualTo("b.txt");
            assertThat(zip.getNextEntry()).isNull();
        }
    }

    @Test
    void opensAnEmptyZip() throws IOException {
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(zip()))) {
            assertThat(zip.getNextEntry()).isNull();
        }
    }

    @Test
    void refusesWhatDoesNotStartAsAZipDoes_whichZipInputStreamReadsAsAnEmptyArchive() {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};

        assertThatThrownBy(() -> Zips.open(new ByteArrayInputStream(png))).isInstanceOf(ZipException.class);
        assertThatThrownBy(() -> Zips.open(new ByteArrayInputStream("PK".getBytes(StandardCharsets.UTF_8))))
                .isInstanceOf(ZipException.class);
        assertThatThrownBy(() -> Zips.open(new ByteArrayInputStream(new byte[0]))).isInstanceOf(ZipException.class);
    }

    @Test
    void readsAtMostAsMuchAsItMay() throws IOException {
        assertThat(Zips.readAtMost(new ByteArrayInputStream(new byte[4]), 4, "a.png")).hasSize(4);
        refused(() -> Zips.readAtMost(new ByteArrayInputStream(new byte[5]), 4, "a.png"),
                HttpStatus.BAD_REQUEST, "a.png in the archive is too large");
    }

    @Test
    void aStoredEntryIsWrittenUncompressed_andReadBackAsItWas() throws IOException {
        byte[] data = new byte[1_000];
        ZipEntry entry = Zips.storedEntry("a.png", data);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            zip.putNextEntry(entry);
            zip.write(data);
            zip.closeEntry();
        }

        assertThat(entry.getMethod()).isEqualTo(ZipEntry.STORED);
        assertThat(bytes.size()).as("a thousand zeros would shrink if compressed").isGreaterThan(data.length);
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(bytes.toByteArray()))) {
            assertThat(zip.getNextEntry().getName()).isEqualTo("a.png");
            assertThat(zip.readAllBytes()).isEqualTo(data);
        }
    }

    @Nested
    class ForEachFile {

        private final Map<String, String> used = new LinkedHashMap<>();

        /** An archive of the files, by name, with their text; a name ending in / is a folder. */
        private static ZipInputStream archive(String... namesAndTexts) throws IOException {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
                for (int i = 0; i < namesAndTexts.length; i += 2) {
                    zip.putNextEntry(new ZipEntry(namesAndTexts[i]));
                    zip.write(namesAndTexts[i + 1].getBytes(StandardCharsets.UTF_8));
                    zip.closeEntry();
                }
            }
            return Zips.open(new ByteArrayInputStream(bytes.toByteArray()));
        }

        private void use(String path, byte[] data) {
            used.put(path, new String(data, StandardCharsets.UTF_8));
        }

        @Test
        void handsOnTheFilesWanted_withForwardSlashes_leavingOutFolders() throws IOException {
            int count = Zips.forEachFile(archive("maps/", "", "maps\\cave.png", "cave", ".DS_Store", "x", "a.png", "a"),
                    new Zips.Limits(2, 10, 100), path -> !path.startsWith("."), this::use);

            assertThat(used).containsExactly(Map.entry("maps/cave.png", "cave"), Map.entry("a.png", "a"));
            assertThat(count).as("the files used; those not wanted do not count towards the limit").isEqualTo(2);
        }

        @Test
        void refusesMoreFilesThanTheLimit() {
            refused(() -> Zips.forEachFile(archive("a", "a", "b", "b", "c", "c"),
                    new Zips.Limits(2, 10, 100), _ -> true, this::use),
                    HttpStatus.BAD_REQUEST, "The archive has more than 2 files");
            assertThat(used).containsOnlyKeys("a", "b");
        }

        @Test
        void refusesAFileLargerThanOneMayBe() {
            refused(() -> Zips.forEachFile(archive("a", "a", "b", "bbbbb"),
                    new Zips.Limits(10, 4, 100), _ -> true, this::use),
                    HttpStatus.BAD_REQUEST, "b in the archive is too large");
        }

        @Test
        void refusesFilesLargerTogetherThanTheyMayBe() {
            refused(() -> Zips.forEachFile(archive("a", "aaaa", "b", "bbbb", "c", "cccc"),
                    new Zips.Limits(10, 4, 10), _ -> true, this::use),
                    HttpStatus.BAD_REQUEST, "The archive is too large when unpacked");
            assertThat(used).containsOnlyKeys("a", "b");
        }

        /** As the generator reads a ZIP of tables: it says what it left out, and reads on as far as it may. */
        @Test
        void aLimitCanStopReadingOrPassOverAFile_ratherThanRefuse() throws IOException {
            List<String> problems = new ArrayList<>();
            Zips.FileUse noting = new Zips.FileUse() {
                @Override
                public void use(String path, byte[] data) {
                    ForEachFile.this.use(path, data);
                }

                @Override
                public void tooManyFiles(int max) {
                    problems.add("more than " + max);
                }

                @Override
                public void tooLarge(String path) {
                    problems.add(path + " too large");
                }

                @Override
                public void tooLargeUnpacked() {
                    problems.add("too large unpacked");
                }
            };

            int count = Zips.forEachFile(archive("a", "a", "big", "bbbbb", "c", "c", "d", "d"),
                    new Zips.Limits(3, 4, 100), _ -> true, noting);
            assertThat(used).containsOnlyKeys("a", "c");
            assertThat(count).isEqualTo(2);
            assertThat(problems).containsExactly("big too large", "more than 3");

            used.clear();
            problems.clear();
            Zips.forEachFile(archive("a", "aaaa", "b", "bbbb", "c", "c"), new Zips.Limits(10, 4, 6), _ -> true,
                    noting);
            assertThat(used).containsOnlyKeys("a");
            assertThat(problems).containsExactly("too large unpacked");
        }
    }
}

