package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.domain.ImageData;

import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;

/** V136 gives each library picture stored before the SHA-256 of its bytes, as the app works it out. */
class LibraryImageHashMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void picturesStoredBefore_getTheirHash() throws Exception {
        byte[] lion = TestImages.pngOfNumber(1);
        db.migrate("135");
        db.execute("INSERT INTO library_image (id, name, content_type, data, created_at) VALUES"
                + " (gen_random_uuid(), 'lion', 'image/png', '\\x" + HexFormat.of().formatHex(lion) + "', now())");

        db.migrate("136");

        assertThat(db.query("SELECT encode(sha256, 'hex') FROM library_image", rs -> rs.getString(1)))
                .containsExactly(HexFormat.of().formatHex(ImageData.sha256(lion)));
    }
}
