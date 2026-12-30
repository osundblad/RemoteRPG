package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** V101 numbers each token's states in the order they were read before it, from 0 for each token. */
@Tag(TestTags.DOCKER)
class TokenStateOrderMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";
    private static final String MAP = "00000000-0000-0000-0000-000000000002";
    private static final String HERO = "00000000-0000-0000-0000-0000000000a1";
    private static final String RAT = "00000000-0000-0000-0000-0000000000a2";
    private static final String PRONE = "00000000-0000-0000-0000-0000000000b1";
    private static final String STUNNED = "00000000-0000-0000-0000-0000000000b2";
    private static final String BLIND = "00000000-0000-0000-0000-0000000000b3";

    @Test
    void eachTokensStatesAreNumberedInTheOrderTheyWereStored() throws Exception {
        db.migrate("100");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                + "('" + SESSION + "', 'States', 'CODE0001', now(), '{}')");
        db.execute("INSERT INTO game_map (id, session_id, name, sort_order, created_at) VALUES ('" + MAP + "', '"
                + SESSION + "', 'Map', 0, now())");
        for (String state : List.of(PRONE, STUNNED, BLIND)) {
            db.execute("INSERT INTO campaign_state (id, session_id, name, icon, has_duration, sort_order) VALUES "
                    + "('" + state + "', '" + SESSION + "', 'S" + state.substring(34) + "', 'x', TRUE, 0)");
        }
        for (String token : List.of(HERO, RAT)) {
            db.execute("INSERT INTO token (id, character_id, session_id, map_id, type, label, x, y, color, "
                    + "created_at) VALUES ('" + token + "', '" + token + "', '" + SESSION + "', '" + MAP
                    + "', 'PC', 'T', 0, 0, '#000000', now())");
        }
        // Stored in this order, which is no order of the keys.
        db.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + HERO + "', '" + BLIND
                + "', 2)");
        db.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + RAT + "', '" + STUNNED
                + "', NULL)");
        db.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + HERO + "', '" + PRONE
                + "', NULL)");
        db.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + HERO + "', '" + STUNNED
                + "', 1)");

        db.migrate("101");

        assertThat(states(HERO)).containsExactly(BLIND + " 0 2", PRONE + " 1 null", STUNNED + " 2 1");
        assertThat(states(RAT)).containsExactly(STUNNED + " 0 null");
        assertThat(db.query("SELECT is_nullable FROM information_schema.columns"
                + " WHERE table_name = 'token_state' AND column_name = 'sort_order'", rs -> rs.getString(1)))
                .containsExactly("NO");
    }

    /** The token's states by their number: state, number, turns left. */
    private static List<String> states(String token) throws Exception {
        return db.query("SELECT state_id, sort_order, turns_left FROM token_state"
                        + " WHERE token_id = '" + token + "' ORDER BY sort_order",
                rs -> rs.getString(1) + " " + rs.getInt(2) + " " + rs.getObject(3));
    }
}
