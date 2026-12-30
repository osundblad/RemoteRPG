package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** V126 stores pictures as they are: those Postgres had compressed are stored anew, and show what they showed. */
@Tag(TestTags.DOCKER)
class PictureStorageMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String CAMPAIGN = "00000000-0000-0000-0000-00000000000a";
    /** 200 000 bytes of 01, which Postgres compresses, and three it does not. */
    private static final String EVEN = "decode(repeat('01', 200000), 'hex')";
    private static final String SMALL = "'\\x010203'::bytea";

    private static final String COMPRESSED = "SELECT count(*) FROM (SELECT data FROM image_data UNION ALL"
            + " SELECT data FROM library_image) d WHERE pg_column_compression(data) IS NOT NULL";
    private static final String HASHES = "SELECT right(id::text, 1), encode(sha256(data), 'hex') FROM"
            + " (SELECT id, data FROM image_data UNION ALL SELECT id, data FROM library_image) d";

    @Test
    void compressedPicturesAreStoredAnew_andNewOnesAsTheyAre() throws Exception {
        db.migrate("125");
        campaignPicture(1, EVEN);
        campaignPicture(2, SMALL);
        libraryPicture(3, EVEN);
        libraryPicture(4, SMALL);
        assertThat(db.queryLong(COMPRESSED)).isEqualTo(2);
        Map<String, String> before = db.queryMap(HASHES);

        db.migrate("126");

        assertThat(db.queryLong(COMPRESSED)).isZero();
        assertThat(db.queryMap(HASHES)).hasSize(4).containsExactlyInAnyOrderEntriesOf(before);

        campaignPicture(5, "decode(repeat('02', 200000), 'hex')");
        libraryPicture(6, EVEN);
        assertThat(db.queryLong(COMPRESSED)).isZero();
    }

    private static void campaignPicture(int number, String data) throws Exception {
        db.execute("INSERT INTO image_data (id, session_id, sha256, size, data, created_at) SELECT "
                + id(number) + ", '" + CAMPAIGN + "', sha256(d), octet_length(d), d, now() FROM (SELECT " + data
                + " AS d) x");
    }

    private static void libraryPicture(int number, String data) throws Exception {
        db.execute("INSERT INTO library_image (id, name, content_type, data, created_at) VALUES (" + id(number)
                + ", 'cave', 'image/png', " + data + ", now())");
    }

    private static String id(int number) {
        return "'00000000-0000-0000-0000-00000000000" + number + "'";
    }
}
