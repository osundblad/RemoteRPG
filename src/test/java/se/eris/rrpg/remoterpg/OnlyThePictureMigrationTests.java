package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.mockito.MockedStatic;
import se.eris.rrpg.remoterpg.service.PictureOnly;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mockStatic;

/** V133 leaves out of the pictures stored before what their files say besides the picture. */
@Tag(TestTags.DOCKER)
class OnlyThePictureMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String CAMPAIGN = "00000000-0000-0000-0000-00000000000a";
    private static final String OTHER = "00000000-0000-0000-0000-00000000000b";

    private static final byte[] GOBLIN = TestImages.pngOfNumber(1);
    private static final byte[] CAVE = TestImages.pngOfNumber(2);
    /** No picture that anything reads. */
    private static final byte[] UNREADABLE = join("GIF89a".getBytes(StandardCharsets.US_ASCII), new byte[3]);

    @Test
    void storedPicturesKeepOnlyThePicture_andThoseThatBecomeTheSameAreKeptOnce() throws Exception {
        db.migrate("132");
        bytes(1, CAMPAIGN, noted(GOBLIN, "at home"));
        bytes(2, CAMPAIGN, GOBLIN);
        bytes(3, CAMPAIGN, noted(GOBLIN, "at work"));
        bytes(4, CAMPAIGN, noted(CAVE, "at home"));
        bytes(5, OTHER, noted(GOBLIN, "at home"));
        bytes(6, OTHER, UNREADABLE);
        bytes(7, OTHER, CAVE);
        bytes(8, OTHER, TestImages.jpegWithASecond());
        byte[] cutBeforeItsHeader = join(Arrays.copyOf(GOBLIN, 8), new byte[20]);
        bytes(9, OTHER, cutBeforeItsHeader);
        library(1, noted(GOBLIN, "at home"));
        library(2, noted(GOBLIN, "at work"));
        library(3, CAVE);
        byte[] failing = noted(CAVE, "fails");
        library(4, failing);

        try (MockedStatic<PictureOnly> _ = mockStatic(PictureOnly.class, call -> {
            if (call.getMethod().getName().equals("ofStored") && Arrays.equals(call.getArgument(0), failing)) {
                throw new IllegalStateException("a picture that cannot be cleaned");
            }
            return call.callRealMethod();
        })) {
            db.migrate("133");
        }

        assertThat(shown()).containsExactlyInAnyOrderEntriesOf(Map.of(
                "1", hex(GOBLIN), "2", hex(GOBLIN), "3", hex(GOBLIN), "4", hex(CAVE), "5", hex(GOBLIN),
                "6", hex(UNREADABLE), "7", hex(CAVE), "8", hex(TestImages.jpeg()), "9", hex(cutBeforeItsHeader)));
        assertThat(db.query("SELECT count(*), bool_and(size = length(data)), bool_and(sha256 = sha256(data))"
                + " FROM image_data", row -> List.of(row.getInt(1), row.getBoolean(2), row.getBoolean(3))))
                .containsExactly(List.of(7, true, true)); // the campaign's goblin once
        assertThat(db.queryMap("SELECT right(id::text, 1), encode(data, 'hex') FROM library_image"))
                .containsExactlyInAnyOrderEntriesOf(Map.of("1", hex(GOBLIN), "2", hex(GOBLIN), "3", hex(CAVE),
                        "4", hex(failing)));
    }

    /** What each picture shows, by its number. */
    private static Map<String, String> shown() throws SQLException {
        return db.queryMap("SELECT right(i.id::text, 1), encode(d.data, 'hex') FROM image i"
                + " JOIN image_data d ON d.id = i.data_id");
    }

    /** Stores the bytes and a picture that shows them, both with this number. */
    private static void bytes(int number, String campaign, byte[] data) throws SQLException {
        db.execute("INSERT INTO image_data (id, session_id, sha256, size, data, created_at) SELECT " + id(number) + ", '"
                + campaign + "', sha256(d), length(d), d, now() FROM (SELECT '\\x" + hex(data) + "'::bytea AS d) x");
        db.execute("INSERT INTO image (id, session_id, name, folder, type, floor, content_type, data_id, created_at)"
                + " VALUES (" + id(number) + ", '" + campaign + "', 'goblin', '', 'TOKEN', false, 'image/png', "
                + id(number) + ", now())");
    }

    private static void library(int number, byte[] data) throws SQLException {
        db.execute("INSERT INTO library_image (id, name, content_type, data, created_at) VALUES (" + id(number)
                + ", 'cave', 'image/png', '\\x" + hex(data) + "', now())");
    }

    /** The PNG with a text after its data. */
    private static byte[] noted(byte[] png, String text) {
        return join(png, TestImages.pngPart("tEXt", ("Comment\0" + text).getBytes(StandardCharsets.US_ASCII)));
    }

    private static byte[] join(byte[] first, byte[] second) {
        return ByteBuffer.allocate(first.length + second.length).put(first).put(second).array();
    }

    private static String hex(byte[] data) {
        return HexFormat.of().formatHex(data);
    }

    private static String id(int number) {
        return "'00000000-0000-0000-0000-00000000000" + number + "'";
    }
}
