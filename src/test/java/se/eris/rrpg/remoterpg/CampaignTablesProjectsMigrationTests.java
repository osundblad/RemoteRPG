package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** The one tables project a campaign's derived values rolled on becomes the only one of its list of them. */
@Tag(TestTags.DOCKER)
class CampaignTablesProjectsMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theLinkedProjectBecomesAListOfOne() throws Exception {
        db.migrate("71");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES "
                + "('00000000-0000-0000-0000-000000000001', 'Linked', 'CODE0001', now(), "
                + "'{\"trackExperience\": true, \"tablesProjectId\": \"00000000-0000-0000-0000-0000000000aa\"}'), "
                + "('00000000-0000-0000-0000-000000000002', 'Unlinked', 'CODE0002', now(), "
                + "'{\"tablesProjectId\": null}'), "
                + "('00000000-0000-0000-0000-000000000003', 'Older', 'CODE0003', now(), '{}')");

        db.migrate("72");

        Map<String, String> rules = db.queryMap("SELECT name, rules::jsonb::text FROM game_session ORDER BY name");
        assertThat(rules).containsExactly(
                Map.entry("Linked", "{\"trackExperience\": true, "
                        + "\"tablesProjectIds\": [\"00000000-0000-0000-0000-0000000000aa\"]}"),
                Map.entry("Older", "{}"),
                Map.entry("Unlinked", "{}"));
    }
}
