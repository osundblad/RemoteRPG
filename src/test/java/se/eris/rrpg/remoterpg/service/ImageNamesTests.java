package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.stream.Stream;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static se.eris.rrpg.remoterpg.Refusals.refused;


/** How an uploaded picture is named, filed and recognized. */
class ImageNamesTests {

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "NULL", value = {
            "Goblin.png|Goblin",
            "monsters/orcs/Big orc.webp|Big orc",
            "C:\\pictures\\Troll.jpg|Troll",
            "archive.tar.gz|archive.tar",
            ".png|.png",
            "' .png'|image",
            "'   '|image",
            "NULL|image",
    })
    void aPictureIsNamedAfterItsFileWithoutTheFoldersAndTheExtension(String file, String name) {
        assertThat(ImageService.nameFromFilename(file)).isEqualTo(name);
    }

    @Test
    void aLongFileNameIsCutToTheStoredLength() {
        assertThat(ImageService.nameFromFilename("x".repeat(300) + ".png")).hasSize(100);
    }

    @Test
    void aPictureNameLeavesOutNul_whichTheDatabaseCannotStore() {
        assertThat(ImageService.nameFromFilename("Or\u0000c.png")).isEqualTo("Orc");
        assertThat(ImageService.nameFromFilename("\u0000.png")).isEqualTo("image");
        assertThat(ImageService.pictureName("\u0000")).isEmpty();
    }

    @Test
    void aPictureNameHasNoBlanksOrControlCharactersAtItsEnds() {
        assertThat(ImageService.pictureName(" \u0001Goblin\u2003 ")).isEqualTo("Goblin");
        assertThat(ImageService.pictureName("\u2003\u0001Goblin\u0001\u2003")).isEqualTo("Goblin");
        assertThat(ImageService.pictureName("\u0085\u00A0Goblin\u007F\u202F")).isEqualTo("Goblin");
        // A control character inside goes before the cut, so what follows it fills the name
        assertThat(ImageService.pictureName("a".repeat(99) + "\u0001bbb")).isEqualTo("a".repeat(99) + "b");
        assertThat(ImageService.pictureName("Big orc")).isEqualTo("Big orc");
        assertThat(ImageService.pictureName(null)).isEmpty();
    }

    /**
     * Characters as they are seen: an emoji, a flag, a family of three, a letter with its accent, a red heart, a hand
     * with its skin tone and the flag of England (a black flag with five tag characters and their end).
     */
    static Stream<String> charactersAsSeen() {
        return Stream.of(
                "\uD83D\uDE00",
                "\uD83C\uDDF8\uD83C\uDDEA",
                "\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67",
                "e\u0301",
                "\u2764\uFE0F",
                "\uD83D\uDC4B\uD83C\uDFFD",
                "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F");
    }

    /** Wherever the cut at the stored length falls inside a character as it is seen, the name ends before it. */
    @ParameterizedTest
    @MethodSource("charactersAsSeen")
    void aLongPictureNameIsCutBetweenCharacters(String character) {
        for (int before = 101 - character.length(); before < 100; before++) {
            String kept = "a".repeat(before);
            assertThat(ImageService.nameFromFilename(kept + character + "b.png")).as("cut after %d", before)
                    .isEqualTo(kept);
        }
        String whole = "a".repeat(100 - character.length()) + character;
        assertThat(ImageService.nameFromFilename(whole + "b.png")).isEqualTo(whole);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "NULL", value = {
            "monsters/orcs|monsters/orcs",
            "monsters\\orcs|monsters/orcs",
            "./monsters/../orcs/|monsters/orcs",
            "' a / b '|a/b",
            "''|''",
            "NULL|''",
    })
    void aFolderKeepsItsNamedPartsOnly_soItNeverPointsOutsideTheLibrary(String path, String folder) {
        assertThat(ImageService.folder(path)).isEqualTo(folder);
    }

    @Test
    void aLongFolderIsCutToTheStoredLength_withoutASlashAtItsEnd() {
        String path = "a".repeat(254) + "/" + "b".repeat(20);

        assertThat(ImageService.folder(path)).isEqualTo("a".repeat(254));
    }

    /** Blanks inside a folder's name are kept, but not at its end when the cut falls among them, Unicode ones too. */
    @ParameterizedTest
    @ValueSource(strings = {" ", "\t", "\u2003", "\u3000"})
    void aLongFolderCutAmongBlanksDoesNotEndInThem(String blank) {
        String kept = "a".repeat(250);

        assertThat(ImageService.folder(kept + blank.repeat(20) + "b")).isEqualTo(kept);
    }

    /** The part the cut falls in is kept only while what is left of it names something; a name may start with a dot. */
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "252|/..b|''",
            "253|/.b|''",
            "251|'/.. b'|''",
            "251|/..\u2003b|''",
            "252|/.bc|/.b",
    })
    void aFolderCutToTheStoredLengthStillKeepsItsNamedPartsOnly(int length, String tail, String keptTail) {
        String kept = "a".repeat(length);

        assertThat(ImageService.folder(kept + tail)).isEqualTo(kept + keptTail);
    }

    /** Wherever the cut at the stored length falls inside a character as it is seen, the folder ends before it. */
    @ParameterizedTest
    @MethodSource("charactersAsSeen")
    void aFolderCutToTheStoredLengthKeepsWholeCharacters(String character) {
        for (int before = 256 - character.length(); before < 255; before++) {
            String kept = "a".repeat(before);
            assertThat(ImageService.folder(kept + character + "b")).as("cut after %d", before).isEqualTo(kept);
        }
        String whole = "a".repeat(255 - character.length()) + character;
        assertThat(ImageService.folder(whole + "b")).isEqualTo(whole);
    }

    @Test
    void aFolderPartHasNoBlanksOrControlCharactersAtItsEnds() {
        assertThat(ImageService.folder("\u0001Monsters\u007F/\u00A0Orcs\u0085")).isEqualTo("Monsters/Orcs");
        assertThat(ImageService.folder("\u0001/\u202F/Orcs")).isEqualTo("Orcs");
        // A control character inside goes before the cut, so what follows it fills the folder
        assertThat(ImageService.folder("a".repeat(254) + "\u0001bbb")).isEqualTo("a".repeat(254) + "b");
    }

    /**
     * What shows as nothing names nothing, and what turns text around is left out: a part of format characters or
     * fillers alone is no part, and one that looks like ".." with them is "..", which is left out too.
     */
    @Test
    void aFolderPartOfWhatShowsAsNothingIsNoPart_andDirectionControlsGo() {
        assertThat(ImageService.folder("Monsters/\u200B/\u3164\u2800/Orcs")).isEqualTo("Monsters/Orcs");
        assertThat(ImageService.folder("Monsters/..\u200B/Orcs")).isEqualTo("Monsters/Orcs");
        assertThat(ImageService.folder("\u202EsrcO\u202C/Orcs")).isEqualTo("srcO/Orcs");
    }

    /** A picture's name loses direction controls, and one of nothing that shows is empty (a file's becomes "image"). */
    @Test
    void aPictureNameOfWhatShowsAsNothingIsEmpty_andDirectionControlsGo() {
        assertThat(ImageService.pictureName("\u200B\uFEFF\u2060")).isEmpty();
        assertThat(ImageService.pictureName("Orc \u202Egnp.exe")).isEqualTo("Orc gnp.exe");
        assertThat(ImageService.nameFromFilename("\u3164\u200B.png")).isEqualTo("image");
    }

    @Test
    void aFolderLeavesOutNul_whichTheDatabaseCannotStore() {
        assertThat(ImageService.folder("Mon\u0000sters/Orcs")).isEqualTo("Monsters/Orcs");
        assertThat(ImageService.folder("\u0000/Orcs")).isEqualTo("Orcs");
        assertThat(ImageService.folder(".\u0000./Orcs")).isEqualTo("Orcs");
    }

    /** A folder takes time in line with its path's length, however long the runs of blanks, dots and slashes. */
    @Test
    void aFolderIsBuiltInTimeInLineWithItsPath_evenALongOne() {
        assertTimeoutPreemptively(Duration.ofSeconds(1), () -> {
            assertThat(ImageService.folder("a" + "\t".repeat(200_000) + "b")).isEqualTo("a");
            assertThat(ImageService.folder(" ./".repeat(200_000) + "x")).isEqualTo("x");
        });
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "89504E470D0A1A0A|image/png",
            "FFD8FFE0|image/jpeg",
            "474946383961|image/gif",
            "524946460000000057454250|image/webp",
    })
    void aPictureIsRecognisedByItsFirstBytes(String hex, String contentType) {
        assertThat(ImageService.detectContentType(bytes(hex))).isEqualTo(contentType);
    }

    @Test
    void anythingElseIsNoPicture() {
        assertThat(ImageService.detectContentType("<svg></svg>".getBytes(StandardCharsets.UTF_8))).isNull();
        assertThat(ImageService.detectContentType(bytes("5249464600000000415649"))).isNull(); // RIFF, but AVI
        assertThat(ImageService.detectContentType(new byte[0])).isNull();
    }

    @Test
    void aStoredPictureIsOneOfTheFourKinds_noLargerThanTheMostAServerHandles() {
        String picture = "0000000049444154" + "35AF061E"; // the start of its data
        byte[] small = bytes("89504E470D0A1A0A" + "0000000D49484452" + "0000000100000001" + "0800000000" + "00000000"
                + picture);
        assertThat(ImageService.pictureType(small, "No picture", "The picture")).isEqualTo("image/png");
        refused(() -> ImageService.pictureType(bytes("3C7376673E"), "x.svg is no picture", "x.svg"),
                HttpStatus.BAD_REQUEST, "x.svg is no picture");
        // The PNG signature, then a header claiming a picture one pixel wider than the most.
        String header = "49484452" + "%08X".formatted(ImageService.MAX_SIDE + 1) + "00000001" + "0800000000";
        CRC32 crc = new CRC32();
        crc.update(bytes(header));
        byte[] wide = bytes("89504E470D0A1A0A" + "0000000D" + header + "%08X".formatted(crc.getValue()) + picture);
        refused(() -> ImageService.pictureType(wide, "No picture", "wide.png"),
                HttpStatus.BAD_REQUEST, "wide.png may be at most " + ImageService.MAX_SIDE + " pixels wide and high");
    }

    private static byte[] bytes(String hex) {
        byte[] data = new byte[hex.length() / 2];
        for (int i = 0; i < data.length; i++) {
            data[i] = (byte) Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16);
        }
        return data;
    }
}
