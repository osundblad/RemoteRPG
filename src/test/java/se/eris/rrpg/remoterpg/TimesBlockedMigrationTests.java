package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Every user gets a count of the times they have been blocked (V121): 1 for those blocked now, so that no sign-in or
 * campaign login of theirs from before (which counts as made at 0) works once they are let back in; 0 for the rest.
 */
@Tag(TestTags.DOCKER)
class TimesBlockedMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    /**
     * Users blocked now have been blocked once, the others never (V121); the calendar addresses stored before count as
     * made at 0 (V122), so Bob's shows nothing once he is let back in, and Ann's still shows hers.
     */
    @Test
    void usersBlockedNowHaveBeenBlockedOnce_theOthersNever_andTheirAddressesCountAsMadeBefore() throws Exception {
        db.migrate("120");
        db.execute("INSERT INTO app_user (id, email, status, created_at, last_signed_in_at, display_name) VALUES "
                + "('00000000-0000-0000-0000-00000000000a', 'ann@example.com', 'APPROVED', now(), now(), 'Ann'), "
                + "('00000000-0000-0000-0000-00000000000b', 'bob@example.com', 'BLOCKED', now(), now(), 'Bob'), "
                + "('00000000-0000-0000-0000-00000000000c', null, 'PENDING', now(), now(), 'Cid')");
        db.execute("INSERT INTO calendar_feed (id, token, user_id, created_at) VALUES "
                + "('00000000-0000-0000-0000-0000000000fa', 'annsaddressannsaddress', "
                + "'00000000-0000-0000-0000-00000000000a', now()), "
                + "('00000000-0000-0000-0000-0000000000fb', 'bobsaddressbobsaddress', "
                + "'00000000-0000-0000-0000-00000000000b', now())");

        db.migrate("121");

        assertThat(db.queryMap("SELECT display_name, times_blocked::text FROM app_user"))
                .containsExactlyInAnyOrderEntriesOf(Map.of("Ann", "0", "Bob", "1", "Cid", "0"));

        db.migrate("122");

        assertThat(db.queryMap("SELECT token, times_blocked::text FROM calendar_feed"))
                .containsExactlyInAnyOrderEntriesOf(Map.of("annsaddressannsaddress", "0",
                        "bobsaddressbobsaddress", "0"));
    }
}
