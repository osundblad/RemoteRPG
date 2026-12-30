package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.assertj.core.api.Assertions.assertThat;

/** Each campaign there was before V134 has an id of its latest save from then on, its own; it goes with the campaign. */
@Tag(TestTags.DOCKER)
class CampaignSaveMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void eachCampaignHasTheIdOfASave() throws Exception {
        db.migrate("133");
        db.execute("INSERT INTO game_session (id, name, join_code, rules, created_at) VALUES"
                + " ('00000000-0000-0000-0000-000000000001', 'One', 'ONE', '{}', now()),"
                + " ('00000000-0000-0000-0000-000000000002', 'Two', 'TWO', '{}', now())");

        db.migrate("134");

        assertThat(db.queryLong("SELECT count(DISTINCT save_id) FROM campaign_save")).isEqualTo(2);
        db.execute("DELETE FROM game_session WHERE name = 'One'");
        assertThat(db.query("SELECT session_id FROM campaign_save", rs -> rs.getString(1)))
                .containsExactly("00000000-0000-0000-0000-000000000002");
    }
}
