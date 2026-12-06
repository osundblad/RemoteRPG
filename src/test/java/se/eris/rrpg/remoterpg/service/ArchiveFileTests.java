package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.arguments;

/**
 * The limits a campaign archive or map file is read within, made small here: how many files it may hold (its folders
 * not counted), how large one of its files may unpack to, and how large all that is read of it together. The limits of
 * real archives are {@link Zips.Limits#ARCHIVE}, too large to reach in a test.
 */
class ArchiveFileTests {

    /** At most three files, each of at most 10 bytes, 25 bytes together. */
    private static final Zips.Limits SMALL = new Zips.Limits(3, 10, 25);
    /** The main file, of 10 bytes. */
    private static final String MAIN = "{\"a\":123}\n";

    /** An archive of the entries, each a name and its text; a name ending in / is a folder. */
    private static byte[] zip(String... namesAndTexts) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (int i = 0; i < namesAndTexts.length; i += 2) {
                zip.putNextEntry(new ZipEntry(namesAndTexts[i]));
                zip.write(namesAndTexts[i + 1].getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bytes.toByteArray();
    }

    /**
     * The archive with the compressed data of its file {@code name} made corrupt: its first byte starts a block of the
     * type DEFLATE keeps for none.
     */
    private static byte[] corrupt(byte[] archive, String name) {
        byte[] corrupt = archive.clone();
        byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
        // The first time the name is written is in the file's own header, 30 bytes in, before its extra field.
        int at = indexOf(corrupt, nameBytes);
        int header = at - 30;
        int extra = (corrupt[header + 28] & 0xff) | (corrupt[header + 29] & 0xff) << 8;
        corrupt[at + nameBytes.length + extra] = (byte) 0xff;
        return corrupt;
    }

    private static int indexOf(byte[] bytes, byte[] part) {
        for (int i = 0; i + part.length <= bytes.length; i++) {
            if (Arrays.equals(bytes, i, i + part.length, part, 0, part.length)) {
                return i;
            }
        }
        throw new IllegalArgumentException("not in the archive");
    }

    /** What {@code use} makes of the archive, read within the small limits as a campaign archive. */
    private static <T> T read(byte[] archive, Function<ArchiveFile, T> use) {
        return ArchiveFile.with(new ByteArrayInputStream(archive), SMALL, "campaign archive", "campaign.json",
                "campaign.json5", use);
    }

    /** The texts of the files of the archive, read one after the other, after its main file's. */
    private static List<String> texts(byte[] archive, String... names) {
        return read(archive, file -> Stream.concat(Stream.of(new String(file.main(), StandardCharsets.UTF_8)),
                Stream.of(names).map(name -> new String(file.file(name), StandardCharsets.UTF_8))).toList());
    }

    @Test
    void readsTheMainFileAndTheOthersWithinTheLimits_folderNotCounted() {
        byte[] archive = zip("pictures/", "", "campaign.json", MAIN, "pictures/a.png", "aaaaaaaaaa", "b.png", "bbbbb",
                "more/", "");

        assertThat(texts(archive, "pictures/a.png", "b.png"))
                .containsExactly(MAIN, "aaaaaaaaaa", "bbbbb");
        boolean none = read(archive, file -> file.file("missing.png") == null);
        assertThat(none).as("a file it does not hold").isTrue();
        String mainName = read(archive, ArchiveFile::mainName);
        assertThat(mainName).isEqualTo("campaign.json");
    }

    static Stream<Arguments> refused() {
        return Stream.of(
                arguments("more files than it may hold, the main file counted",
                        zip("campaign.json", MAIN, "a.png", "a", "b.png", "b", "c.png", "c"), List.of(),
                        "The archive has more than 3 files"),
                arguments("a file larger than one may be",
                        zip("campaign.json", MAIN, "a.png", "aaaaaaaaaaa"), List.of("a.png"),
                        "a.png in the archive is too large"),
                arguments("files larger together than they may be, the main file counted",
                        zip("campaign.json", MAIN, "a.png", "aaaaaaaaaa", "b.png", "bbbbbbbbbb"),
                        List.of("a.png", "b.png"), "The archive is too large when unpacked"),
                arguments("no main file",
                        zip("a.png", "a"), List.of(), "The file is not a campaign archive: campaign.json is missing"),
                arguments("both main files",
                        zip("campaign.json", MAIN, "campaign.json5", MAIN), List.of(),
                        "The archive has both campaign.json and campaign.json5"),
                arguments("a main file whose compressed data is corrupt",
                        corrupt(zip("campaign.json", MAIN, "a.png", "a"), "campaign.json"), List.of(),
                        "The file is not a valid campaign archive"),
                arguments("another file whose compressed data is corrupt",
                        corrupt(zip("campaign.json", MAIN, "a.png", "aaaaaaaa"), "a.png"), List.of("a.png"),
                        "The file is not a valid campaign archive"),
                arguments("no archive at all",
                        "campaign".getBytes(StandardCharsets.UTF_8), List.of(),
                        "The file is not a valid campaign archive"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource
    void refused(String what, byte[] archive, List<String> read, String message) {
        assertThatThrownBy(() -> texts(archive, read.toArray(String[]::new)))
                .as(what)
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getReason()).isEqualTo(message);
                });
    }

    @Test
    void theMainFileAloneMayBeLargerThanAnotherFile_butNotThanAllTogether() {
        String large = "x".repeat(25);
        assertThat(texts(zip("campaign.json", large))).containsExactly(large);

        assertThatThrownBy(() -> ArchiveFile.with(new ByteArrayInputStream(zip("campaign.json", large)),
                new Zips.Limits(3, 10, 20), "map file", "campaign.json", "campaign.json5", ArchiveFile::main))
                .isInstanceOfSatisfying(ResponseStatusException.class, e ->
                        assertThat(e.getReason()).isEqualTo("The archive is too large when unpacked"));
    }

    @Test
    void theLimitsOfARealArchiveAreThoseOfTheOtherArchivesOfPicturesAndMaps() {
        assertThat(Zips.Limits.ARCHIVE).isEqualTo(new Zips.Limits(Zips.MAX_FILES, Zips.MAX_IMAGE_BYTES,
                Zips.MAX_TOTAL_BYTES));
    }

    @Test
    void tellsACampaignArchiveFromAMapFile_byWhatIsAtItsTop() {
        assertThat(ArchiveService.isCampaignArchive(new ByteArrayInputStream(zip("campaign.json", MAIN)))).isTrue();
        assertThat(ArchiveService.isCampaignArchive(new ByteArrayInputStream(zip("campaign.json5", MAIN)))).isTrue();
        // A map in a ZIP archive, or the main file in a folder of it
        assertThat(ArchiveService.isCampaignArchive(new ByteArrayInputStream(zip("cellar.dd2vtt", MAIN)))).isFalse();
        assertThat(ArchiveService.isCampaignArchive(new ByteArrayInputStream(zip("old/campaign.json", MAIN))))
                .isFalse();
        // Not a ZIP archive at all, such as a map file itself
        assertThat(ArchiveService.isCampaignArchive(
                new ByteArrayInputStream(MAIN.getBytes(StandardCharsets.UTF_8)))).isFalse();
    }
}
