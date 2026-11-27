package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** V101 numbers each token's states in the order they were read before it, from 0 for each token. */
class TokenStateOrderMigrationTests {

    static PostgreSQLContainer postgres;

    @BeforeAll
    static void start() {
        postgres = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES);
        postgres.start();
    }

    @AfterAll
    static void stop() {
        postgres.stop();
    }

    private Flyway flyway(String target) {
        return Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .target(target)
                .load();
    }

    private static final String SESSION = "00000000-0000-0000-0000-000000000001";
    private static final String MAP = "00000000-0000-0000-0000-000000000002";
    private static final String HERO = "00000000-0000-0000-0000-0000000000a1";
    private static final String RAT = "00000000-0000-0000-0000-0000000000a2";
    private static final String PRONE = "00000000-0000-0000-0000-0000000000b1";
    private static final String STUNNED = "00000000-0000-0000-0000-0000000000b2";
    private static final String BLIND = "00000000-0000-0000-0000-0000000000b3";

    @Test
    void eachTokensStatesAreNumberedInTheOrderTheyWereStored() throws Exception {
        flyway("100").migrate();
        try (Connection c = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
                postgres.getPassword()); Statement st = c.createStatement()) {
            st.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                    + "('" + SESSION + "', 'States', 'CODE0001', now(), '{}')");
            st.execute("INSERT INTO game_map (id, session_id, name, sort_order, created_at) VALUES ('" + MAP + "', '"
                    + SESSION + "', 'Map', 0, now())");
            for (String state : List.of(PRONE, STUNNED, BLIND)) {
                st.execute("INSERT INTO campaign_state (id, session_id, name, icon, has_duration, sort_order) VALUES "
                        + "('" + state + "', '" + SESSION + "', 'S" + state.substring(34) + "', 'x', TRUE, 0)");
            }
            for (String token : List.of(HERO, RAT)) {
                st.execute("INSERT INTO token (id, character_id, session_id, map_id, type, label, x, y, color, "
                        + "created_at) VALUES ('" + token + "', '" + token + "', '" + SESSION + "', '" + MAP
                        + "', 'PC', 'T', 0, 0, '#000000', now())");
            }
            // Stored in this order, which is no order of the keys.
            st.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + HERO + "', '" + BLIND
                    + "', 2)");
            st.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + RAT + "', '" + STUNNED
                    + "', NULL)");
            st.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + HERO + "', '" + PRONE
                    + "', NULL)");
            st.execute("INSERT INTO token_state (token_id, state_id, turns_left) VALUES ('" + HERO + "', '" + STUNNED
                    + "', 1)");

            flyway("101").migrate();

            assertThat(states(st, HERO)).containsExactly(BLIND + " 0 2", PRONE + " 1 null", STUNNED + " 2 1");
            assertThat(states(st, RAT)).containsExactly(STUNNED + " 0 null");
            try (ResultSet rs = st.executeQuery("SELECT is_nullable FROM information_schema.columns"
                    + " WHERE table_name = 'token_state' AND column_name = 'sort_order'")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getString(1)).isEqualTo("NO");
            }
        }
    }

    /** The token's states by their number: state, number, turns left. */
    private static List<String> states(Statement st, String token) throws Exception {
        List<String> states = new ArrayList<>();
        try (ResultSet rs = st.executeQuery("SELECT state_id, sort_order, turns_left FROM token_state"
                + " WHERE token_id = '" + token + "' ORDER BY sort_order")) {
            while (rs.next()) {
                states.add(rs.getString(1) + " " + rs.getInt(2) + " " + rs.getObject(3));
            }
        }
        return states;
    }
}
