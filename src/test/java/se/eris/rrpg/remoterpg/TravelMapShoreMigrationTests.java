package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.assertj.core.api.Assertions.assertThat;

/** The travel maps there were before V141 count as painted all over, and their sites stay in the middle of their hexes. */
@Tag(TestTags.DOCKER)
class TravelMapShoreMigrationTests {

    private static final String CAMPAIGN = "00000000-0000-0000-0000-000000000001";
    private static final String MAP = "00000000-0000-0000-0000-000000000002";

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theirHexesArePainted_andTheirSitesInTheMiddle() throws Exception {
        db.migrate("140");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES ('" + CAMPAIGN
                + "', 'Old', 'OLDOLD', now(), '{}')");
        db.execute("INSERT INTO game_map (id, session_id, name, sort_order, world_width, world_height, created_at,"
                + " rules) VALUES ('" + MAP
                + "', '" + CAMPAIGN + "', 'The North', 0, 700, 700, now(), '{}')");
        db.execute("INSERT INTO travel_map (map_id, columns, rows, terrain, vegetation, altitude, lines, explored,"
                + " party_name) VALUES ('" + MAP + "', 5, 5, '', '', '', '', '', 'The party')");
        db.execute("INSERT INTO travel_site (id, session_id, map_id, hex, type, name, player_text, gm_text, hidden,"
                + " created_at) VALUES ('" + MAP + "', '" + CAMPAIGN + "', '" + MAP
                + "', 3, 'TOWN', 'Haven', '', '', false, now())");

        db.migrate("141");

        assertThat(db.query("SELECT encode(painted, 'hex') || '|' || encode(side_roads, 'hex') || '|'"
                + " || (picture_id IS NULL) FROM travel_map", rs -> rs.getString(1)))
                .containsExactly("ffffffff|" + "00".repeat(3 * 25) + "|true");
        assertThat(db.queryLong("SELECT place FROM travel_site")).isZero();
    }
}
