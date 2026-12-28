package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The travel maps there were before V141 are left as they are, their sites in the middle of their hexes, and the version
 * before can go on saving them.
 */
class TravelMapShoreMigrationTests {

    private static final String CAMPAIGN = "00000000-0000-0000-0000-000000000001";
    private static final String MAP = "00000000-0000-0000-0000-000000000002";

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theirSitesAreInTheMiddle_andTheVersionBeforeCanGoOn() throws Exception {
        db.migrate("140");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES ('" + CAMPAIGN
                + "', 'Old', 'OLDOLD', now(), '{}')");
        db.execute("INSERT INTO game_map (id, session_id, name, sort_order, world_width, world_height, created_at,"
                + " rules) VALUES ('" + MAP
                + "', '" + CAMPAIGN + "', 'The North', 0, 700, 700, now(), '{}')");
        String save = "INSERT INTO travel_map (map_id, columns, rows, terrain, vegetation, altitude, lines, explored,"
                + " party_name) VALUES ('" + MAP + "', 5, 5, '', '', '', '', '', 'The party')"
                + " ON CONFLICT (map_id) DO UPDATE SET party_name = excluded.party_name || '!'";
        db.execute(save);
        db.execute("INSERT INTO travel_site (id, session_id, map_id, hex, type, name, player_text, gm_text, hidden,"
                + " created_at) VALUES ('" + MAP + "', '" + CAMPAIGN + "', '" + MAP
                + "', 3, 'TOWN', 'Haven', '', '', false, now())");

        db.migrate("141");

        db.execute(save);
        assertThat(db.query("SELECT party_name || (painted IS NULL AND side_roads IS NULL AND picture_id IS NULL)"
                + " FROM travel_map", rs -> rs.getString(1))).containsExactly("The party!true");
        assertThat(db.queryLong("SELECT place FROM travel_site")).isZero();
    }
}
