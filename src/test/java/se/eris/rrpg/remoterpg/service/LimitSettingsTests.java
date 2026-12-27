package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.service.LimitSettings.Change;

import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** The limits a superadmin changes: in force at once, kept over a restart, and only those that are not the default. */
@ApplicationTest
class LimitSettingsTests {

    @Autowired
    LimitSettings settings;
    @Autowired
    Limits limits;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    TransactionTemplate transaction;

    @AfterEach
    void setThemBack() {
        store("{}");
        settings.read();
    }

    private void store(String json) {
        transaction.executeWithoutResult(_ -> jdbc.update("update server_limits set changed = ? where id = 1", json));
    }

    private String stored() {
        return jdbc.queryForObject("select changed from server_limits where id = 1", String.class);
    }

    @Test
    void aChangeIsInForceAtOnceAndAfterARestart() {
        assertThat(settings.change(Map.of("tokensPerMap", 100L), null))
                .containsExactly(new Change("tokensPerMap", 500, 100));
        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(100);

        limits.change(Map.of()); // as the server starts
        settings.read();

        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(100);
    }

    @Test
    void onlyThoseThatAreNotTheDefaultAreStored_andNullSetsOneBack() {
        settings.change(Map.of("tokensPerMap", 100L, "mapsPerCampaign", 7L, "notesPerMap", 200L), null);
        assertThat(stored()).isEqualTo("{\"mapsPerCampaign\":7,\"tokensPerMap\":100}");

        Map<String, Long> back = new HashMap<>();
        back.put("tokensPerMap", null);

        assertThat(settings.change(back, null)).containsExactly(new Change("tokensPerMap", 100, 500));
        assertThat(stored()).as("the others stay changed").isEqualTo("{\"mapsPerCampaign\":7}");
        assertThat(settings.change(Map.of("mapsPerCampaign", 7L), null)).as("no change").isEmpty();
    }

    @Test
    void whatCannotBeSetRefusesTheWholeChange() {
        refused(() -> settings.change(null, null), HttpStatus.BAD_REQUEST, "Choose a limit");
        refused(() -> settings.change(Map.of(), null), HttpStatus.BAD_REQUEST, "Choose a limit");
        refused(() -> settings.change(Map.of("tokensPerMap", 100L, "dragons", 1L), null), HttpStatus.BAD_REQUEST,
                "no such limit");
        refused(() -> settings.change(Map.of("tokensPerMap", 501L), null), HttpStatus.BAD_REQUEST, "from 20 to 500");
        refused(() -> settings.change(Map.of("tokensPerMap", 19L), null), HttpStatus.BAD_REQUEST, "from 20 to 500");

        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(500);
        assertThat(stored()).isEqualTo("{}");
    }

    @Test
    void whatIsStoredIsReadAsFarAsTheAppKnowsIt() {
        store("{\"tokensPerMap\": 9000, \"gone\": 3, \"notesPerMap\": \"many\", \"mapsPerCampaign\": 2}");
        settings.read();

        assertThat(limits.of(Limit.TOKENS_PER_MAP)).as("no more than the app allows").isEqualTo(500);
        assertThat(limits.of(Limit.NOTES_PER_MAP)).as("no number").isEqualTo(200);
        assertThat(limits.of(Limit.MAPS_PER_CAMPAIGN)).isEqualTo(2);
    }

    @Test
    void withATextThatCannotBeReadTheDefaultsAreInForce() {
        settings.change(Map.of("tokensPerMap", 100L), null);
        store("{oops");
        settings.read();

        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(500);
    }

    @Test
    void nothingIsSavedOverWhatSomebodyElseChangedMeanwhile() {
        settings.change(Map.of("tokensPerMap", 100L), Map.of("tokensPerMap", 500L));

        refused(() -> settings.change(Map.of("tokensPerMap", 50L, "notesPerMap", 20L),
                Map.of("tokensPerMap", 500L, "notesPerMap", 200L)), HttpStatus.CONFLICT, "Somebody else");
        refused(() -> settings.change(Map.of("tokensPerMap", 50L), Map.of()), HttpStatus.CONFLICT, "Somebody else");

        assertThat(settings.change(Map.of("tokensPerMap", 50L, "notesPerMap", 20L),
                Map.of("tokensPerMap", 100L, "notesPerMap", 200L)))
                .containsExactlyInAnyOrder(new Change("tokensPerMap", 100, 50), new Change("notesPerMap", 200, 20));
    }
}
