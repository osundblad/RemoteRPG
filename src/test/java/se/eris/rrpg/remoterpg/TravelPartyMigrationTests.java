package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.assertj.core.api.Assertions.assertThat;

/** The one party a travel map had before V142 is its first one, where it was and as it looked. */
@Tag(TestTags.DOCKER)
class TravelPartyMigrationTests {

    private static final String CAMPAIGN = "00000000-0000-0000-0000-000000000001";
    private static final String NORTH = "00000000-0000-0000-0000-000000000002";
    private static final String SOUTH = "00000000-0000-0000-0000-000000000003";
    private static final String WAGON = "00000000-0000-0000-0000-000000000004";

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theirPartyIsTheFirst_withTheMapsId() throws Exception {
        db.migrate("141");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES ('" + CAMPAIGN
                + "', 'Old', 'OLDOLD', now(), '{}')");
        map(NORTH, 0, "7, 'The Few', '" + WAGON + "'");
        map(SOUTH, 1, "NULL, 'The party', NULL");

        db.migrate("142");

        assertThat(db.query("SELECT concat_ws('|', map_id, id, sort_order, kind, hex, name, image_id, hidden, behind)"
                + " FROM travel_party ORDER BY map_id", rs -> rs.getString(1))).containsExactly(
                NORTH + "|" + NORTH + "|0|PLAYERS|7|The Few|" + WAGON + "|f|0",
                SOUTH + "|" + SOUTH + "|0|PLAYERS|The party|f|0");
        assertThat(db.queryLong("SELECT count(*) FROM travel_party_member")).isZero();
        db.execute("DELETE FROM game_map WHERE id = '" + NORTH + "'");
        assertThat(db.queryLong("SELECT count(*) FROM travel_party")).as("goes with its map").isEqualTo(1);
    }

    private static void map(String id, int order, String party) throws Exception {
        db.execute("INSERT INTO game_map (id, session_id, name, sort_order, world_width, world_height, created_at,"
                + " rules) VALUES ('" + id + "', '" + CAMPAIGN + "', 'Map', " + order + ", 700, 700, now(), '{}')");
        db.execute("INSERT INTO travel_map (map_id, columns, rows, terrain, vegetation, altitude, lines, explored,"
                + " painted, side_roads, party_hex, party_name, party_image_id) VALUES ('" + id
                + "', 5, 5, '', '', '', '', '', '', '', " + party + ")");
    }
}
