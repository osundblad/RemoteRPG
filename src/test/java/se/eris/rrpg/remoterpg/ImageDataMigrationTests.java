package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * V110 moves the pictures' bytes into image_data, one row for each campaign's distinct bytes: pictures of a campaign
 * that showed the same bytes share them, while another campaign keeps its own; every picture keeps its id and shows
 * what it showed.
 */
@Tag(TestTags.DOCKER)
class ImageDataMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String CAMPAIGN = "00000000-0000-0000-0000-00000000000a";
    private static final String OTHER = "00000000-0000-0000-0000-00000000000b";

    @Test
    void picturesOfACampaignWithTheSameBytesShareThem_eachKeepingWhatItShows() throws Exception {
        db.migrate("109");
        db.execute("INSERT INTO image (id, session_id, name, folder, type, floor, content_type, data, created_at) VALUES "
                + "('00000000-0000-0000-0000-000000000001', '" + CAMPAIGN + "', 'goblin', '', 'TOKEN', false,"
                + " 'image/png', '\\x0102', '2026-01-02T00:00:00Z'), "
                + "('00000000-0000-0000-0000-000000000002', '" + CAMPAIGN + "', 'goblin', '', 'TOKEN', false,"
                + " 'image/png', '\\x0102', '2026-01-01T00:00:00Z'), "
                + "('00000000-0000-0000-0000-000000000003', '" + CAMPAIGN + "', 'cave', '', 'BACKGROUND', false,"
                + " 'image/png', '\\x030405', '2026-01-03T00:00:00Z'), "
                + "('00000000-0000-0000-0000-000000000004', '" + OTHER + "', 'goblin', '', 'TOKEN', false,"
                + " 'image/png', '\\x0102', '2026-01-04T00:00:00Z')");

        db.migrate("110");

        // What each picture shows, by its id: the same as before
        assertThat(db.queryMap("SELECT right(i.id::text, 1), encode(d.data, 'hex') FROM image i"
                + " JOIN image_data d ON d.id = i.data_id"))
                .containsExactlyInAnyOrderEntriesOf(Map.of("1", "0102", "2", "0102", "3", "030405", "4", "0102"));
        // One row for each campaign's bytes, made when the first picture of them was, with their length and hash
        assertThat(db.query("SELECT session_id::text, encode(data, 'hex'), size, sha256 = sha256(data),"
                        + " created_at = '2026-01-01T00:00:00Z' OR session_id <> '" + CAMPAIGN + "'"
                        + " OR data <> '\\x0102'::bytea FROM image_data",
                rs -> List.of(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getBoolean(4), rs.getBoolean(5))))
                .containsExactlyInAnyOrder(
                        List.of(CAMPAIGN, "0102", 2, true, true),
                        List.of(CAMPAIGN, "030405", 3, true, true),
                        List.of(OTHER, "0102", 2, true, true));
        assertThat(db.queryLong("SELECT count(DISTINCT data_id) FROM image WHERE right(id::text, 1) IN ('1', '2')"))
                .isEqualTo(1);
        assertThat(db.queryLong("SELECT count(*) FROM information_schema.columns"
                + " WHERE table_name = 'image' AND column_name IN ('data', 'sha')")).isZero();
    }
}
