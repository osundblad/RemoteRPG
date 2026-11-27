package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** How an uploaded picture is named, filed and recognised. */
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
        assertThat(ImageService.pictureType(bytes("FFD8FFE0"), "No picture", "The picture")).isEqualTo("image/jpeg");
        assertThatThrownBy(() -> ImageService.pictureType(bytes("3C7376673E"), "x.svg is no picture", "x.svg"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("x.svg is no picture");
        // The PNG signature, then a header claiming a picture one pixel wider than the most.
        String header = "49484452" + "%08X".formatted(ImageService.MAX_SIDE + 1) + "00000001" + "0800000000";
        CRC32 crc = new CRC32();
        crc.update(bytes(header));
        byte[] wide = bytes("89504E470D0A1A0A" + "0000000D" + header + "%08X".formatted(crc.getValue()));
        assertThatThrownBy(() -> ImageService.pictureType(wide, "No picture", "wide.png"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("wide.png may be at most " + ImageService.MAX_SIDE + " pixels wide and high");
    }

    private static byte[] bytes(String hex) {
        byte[] data = new byte[hex.length() / 2];
        for (int i = 0; i < data.length; i++) {
            data[i] = (byte) Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16);
        }
        return data;
    }
}
