package db.migration;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.MigrationDatabase;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.service.DisplayNames;

import java.sql.SQLException;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * People's names stored before V127 lose their emoji; a name left empty, or that looks like an admin's only without
 * them, becomes "Player", and one that then shows as another user's is numbered (see
 * {@link V127__names_without_emoji}).
 */
@Tag(TestTags.DOCKER)
class NamesWithoutEmojiMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String CAMPAIGN = "00000000-0000-0000-0000-0000000000c0";

    /** A user made {@code minute} minutes into the day, numbered {@code n} in their id, with the key of the time. */
    private static void user(int n, String displayName, int minute, boolean admin) throws SQLException {
        db.execute("INSERT INTO app_user (id, email, status, admin, created_at, last_signed_in_at, display_name,"
                + " display_name_key) VALUES ('" + id(n) + "', 'user" + n + "@example.com', 'APPROVED', " + admin
                + ", timestamp '2026-12-01 10:00' + interval '" + minute + " minutes', now(), '" + displayName + "',"
                + " '" + DisplayNames.key(displayName) + "')");
    }

    private static void user(int n, String displayName, int minute) throws SQLException {
        user(n, displayName, minute, false);
    }

    /** A member of the campaign: a user's ({@code user} their number) or a guest's ({@code user} 0). */
    private static void member(int n, int user, String displayName) throws SQLException {
        db.execute("INSERT INTO participant (id, session_id, display_name, role, created_at, rejoin_key_hash, user_id)"
                + " VALUES ('" + memberId(n) + "', '" + CAMPAIGN + "', '" + displayName + "', 'PLAYER', now(),"
                + " '" + n + "', " + (user == 0 ? "NULL" : "'" + id(user) + "'") + ")");
    }

    private static String id(int n) {
        return "00000000-0000-0000-0000-%012d".formatted(n);
    }

    private static String memberId(int n) {
        return "00000000-0000-0000-0001-%012d".formatted(n);
    }

    @BeforeAll
    static void migratedWithEmojiInNames() throws Exception {
        db.migrate("126");
        user(1, "Bob \uD83D\uDEE1\uFE0F", 0); // made first, but Bob without emoji keeps the name
        user(2, "Bob", 2);
        user(3, "\uD83D\uDE42", 3);
        user(4, "Player", 4);
        user(5, "Sta\uD83D\uDE42ff", 5); // the emoji kept the word apart
        user(6, "Sta\uD83C\uDFB2ff", 6, true); // the same, an approved admin's
        user(7, "Admin \uD83D\uDC51", 7); // an admin's word before too: given to an admin or a superadmin
        user(8, "Zo\u00EB \u2713", 8);
        user(9, "Anna", 9);
        // The newer one's key is already "anna 1" (the selector after a digit is kept, but not in the key), which the
        // older one's name becomes without its emoji
        user(10, "Anna 1 \uD83D\uDE42", 10);
        user(11, "Anna 1\uFE0F", 11);
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES"
                + " ('" + CAMPAIGN + "', 'Old campaign', 'OLDCODE1', now(), '{}')");
        member(1, 1, "Bob \uD83D\uDEE1\uFE0F");
        member(2, 9, "Anna");
        member(3, 0, "Guest \uD83C\uDFB2");
        member(4, 0, "\uD83C\uDFB2");
        member(5, 0, "Ro\uD83D\uDE42ot");
        member(6, 0, "Plain Guest");

        db.migrate("127");
    }

    @Test
    void usersNamesLoseTheirEmoji() throws Exception {
        Map<String, String> names = db.queryMap("SELECT id, display_name FROM app_user");

        assertThat(names).containsEntry(id(1), "Bob 2")
                .containsEntry(id(2), "Bob")
                // nothing left, and Player taken
                .containsEntry(id(3), "Player 2")
                .containsEntry(id(4), "Player")
                // an admin's word only without the emoji, for a user who is no admin
                .containsEntry(id(5), "Player 3")
                .containsEntry(id(6), "Staff")
                .containsEntry(id(7), "Admin")
                .containsEntry(id(8), "Zo\u00EB")
                .containsEntry(id(9), "Anna")
                .containsEntry(id(10), "Anna 1")
                .containsEntry(id(11), "Anna 1 2")
                .allSatisfy((id, name) -> assertThat(DisplayNames.holdsEmoji(name)).as(name).isFalse());
    }

    @Test
    void eachNameGetsTheKeyTheAppWorksOut() throws Exception {
        Map<String, String> keys = db.queryMap("SELECT display_name, display_name_key FROM app_user");

        assertThat(keys).hasSize(11).allSatisfy((name, key) -> assertThat(key).isEqualTo(DisplayNames.key(name)));
    }

    @Test
    void membersFollowTheirUsers_andGuestsLoseTheirEmoji() throws Exception {
        Map<String, String> names = db.queryMap("SELECT id, display_name FROM participant");

        assertThat(names).containsEntry(memberId(1), "Bob 2")
                .containsEntry(memberId(2), "Anna")
                .containsEntry(memberId(3), "Guest")
                .containsEntry(memberId(4), "Player")
                .containsEntry(memberId(5), "Player")
                .containsEntry(memberId(6), "Plain Guest");
    }
}
