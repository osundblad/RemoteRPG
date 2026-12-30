package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.domain.ImageData;

import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;

/** V136 gives each library picture the SHA-256 of its bytes, as the app works it out, whoever writes the picture. */
@Tag(TestTags.DOCKER)
class LibraryImageHashMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void picturesStoredBefore_getTheirHash() throws Exception {
        db.migrate("135");
        insert("lion", TestImages.pngOfNumber(1));

        db.migrate("136");

        assertThat(hashOf("lion")).isEqualTo(sha256(TestImages.pngOfNumber(1)));

        // As the version before writes one, should it be put back, and as a later migration may change one
        insert("cow", TestImages.pngOfNumber(2));
        assertThat(hashOf("cow")).isEqualTo(sha256(TestImages.pngOfNumber(2)));
        db.execute("UPDATE library_image SET data = '\\x" + HexFormat.of().formatHex(TestImages.pngOfNumber(3))
                + "' WHERE name = 'cow'");
        assertThat(hashOf("cow")).isEqualTo(sha256(TestImages.pngOfNumber(3)));
    }

    private static void insert(String name, byte[] data) throws Exception {
        db.execute("INSERT INTO library_image (id, name, content_type, data, created_at) VALUES (gen_random_uuid(), '"
                + name + "', 'image/png', '\\x" + HexFormat.of().formatHex(data) + "', now())");
    }

    private static String hashOf(String name) throws Exception {
        return db.query("SELECT encode(sha256, 'hex') FROM library_image WHERE name = '" + name + "'",
                rs -> rs.getString(1)).getFirst();
    }

    private static String sha256(byte[] data) {
        return HexFormat.of().formatHex(ImageData.sha256(data));
    }
}
