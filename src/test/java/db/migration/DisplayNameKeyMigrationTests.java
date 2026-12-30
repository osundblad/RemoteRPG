package db.migration;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.MigrationDatabase;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.service.DisplayNames;

import java.sql.SQLException;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Users' display names stored before V125 are tidied as a name given now is, and get the key they are unique by from
 * then on; names that then show the same are numbered, and guests' and members' names follow (see
 * {@link V125__display_name_keys}).
 */
@Tag(TestTags.DOCKER)
class DisplayNameKeyMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static final String CAMPAIGN = "00000000-0000-0000-0000-0000000000c0";

    /** A user made {@code minute} minutes into the day, numbered {@code n} in their id. */
    private static void user(int n, String displayName, int minute, boolean admin, String status) throws SQLException {
        db.execute("INSERT INTO app_user (id, email, status, admin, created_at, last_signed_in_at, display_name) VALUES"
                + " ('" + id(n) + "', 'user" + n + "@example.com', '" + status + "', " + admin + ","
                + " timestamp '2026-12-01 10:00' + interval '" + minute + " minutes', now(), '" + displayName + "')");
    }

    private static void user(int n, String displayName, int minute) throws SQLException {
        user(n, displayName, minute, false, "APPROVED");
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
    static void migratedWithOldNames() throws Exception {
        db.migrate("124");
        user(1, "Bob", 1);
        user(2, "Mallory\u202E", 2);
        user(3, "Zoe\u0301", 3); // decomposed: shows as Zo\u00E9, which user 4 is called
        user(4, "Zo\u00E9", 4);
        user(5, "Zo\u00E9 2", 5);
        user(6, "Ann\u00A0Lee", 6);
        user(7, "Ann  Lee", 7);
        user(8, "\uFF22\uFF4F\uFF42", 8); // full-width Bob: shows nearly as Bob
        user(9, "\u200B\u2060", 9);
        user(10, "Player", 10);
        user(11, "st\u200Daff", 11);
        user(12, "Admin Olle", 12);
        user(13, "ro\u200Dot", 13, true, "APPROVED");
        user(14, "sy\u200Dstem", 14, true, "PENDING");
        user(15, "x".repeat(49) + "\u200D", 15);
        user(16, "x".repeat(49), 16);
        user(17, "Ol\u200Dle", 0); // made first, but changed by the tidying: Olle keeps the name
        user(18, "Olle", 18);
        user(19, "\uA4EE\uA4D3\uA4DF\uA4F2\uA4E0", 19); // Lisu ADMIN, a look-alike newly known
        user(20, "\u13AA\u13A0\u13B7\u13A5N", 20, true, "APPROVED"); // Cherokee ADMIN, an approved admin's
        db.execute("INSERT INTO game_session (id, name, join_code, created_at, rules) VALUES"
                + " ('" + CAMPAIGN + "', 'Old campaign', 'OLDCODE1', now(), '{}')");
        member(1, 3, "Zoe\u0301");
        member(2, 1, "Bob");
        member(3, 0, "Guest\u202E");
        member(4, 0, "sy\u200Cstem");
        member(5, 0, "\u200B");
        member(6, 0, "Admin Guest");
        member(7, 0, "Plain Guest");
        member(8, 0, "\uA4E3\uA4F3\uA4F3\uA4D4"); // Lisu ROOT

        db.migrate("125");
    }

    @Test
    void namesAreTidied_andThoseThatShowAsAnothersAreNumbered() throws Exception {
        Map<String, String> names = db.queryMap("SELECT id, display_name FROM app_user");

        assertThat(names).containsEntry(id(1), "Bob")
                .containsEntry(id(2), "Mallory")
                // tidied, Zo\u00E9 is user 4's, unchanged, and Zo\u00E9 2 is user 5's
                .containsEntry(id(3), "Zo\u00E9 3")
                .containsEntry(id(4), "Zo\u00E9")
                .containsEntry(id(5), "Zo\u00E9 2")
                // both tidied to Ann Lee: the one made first keeps it
                .containsEntry(id(6), "Ann Lee")
                .containsEntry(id(7), "Ann Lee 2")
                // unchanged, but with Bob's key: Bob was made first
                .containsEntry(id(8), "\uFF22\uFF4F\uFF42 2")
                // nothing left, and Player taken
                .containsEntry(id(9), "Player 2")
                .containsEntry(id(10), "Player")
                // an admin's word only now, for a user who is no admin
                .containsEntry(id(11), "Player 3")
                // an admin's word before too: given to an admin or a superadmin, so left
                .containsEntry(id(12), "Admin Olle")
                // an approved admin keeps theirs; one waiting for approval is no admin
                .containsEntry(id(13), "root")
                .containsEntry(id(14), "Player 4")
                // tidied to user 16's name, which is unchanged: cut so that the number fits
                .containsEntry(id(15), "x".repeat(48) + " 2")
                .containsEntry(id(16), "x".repeat(49))
                .containsEntry(id(17), "Olle 2")
                .containsEntry(id(18), "Olle")
                // an admin's word in look-alikes from Unicode's confusables, which the check before did not know
                .containsEntry(id(19), "Player 5")
                .containsEntry(id(20), "\u13AA\u13A0\u13B7\u13A5N");
    }

    @Test
    void eachNameGetsTheKeyTheAppWorksOut() throws Exception {
        Map<String, String> keys = db.queryMap("SELECT display_name, display_name_key FROM app_user");

        assertThat(keys).hasSize(20).allSatisfy((name, key) -> assertThat(key).isEqualTo(DisplayNames.key(name)));
    }

    /** The key is unique in the database: no two users can have names that show the same, not even at once. */
    @Test
    void namesThatShowTheSameAreRefusedByTheDatabase() {
        assertThatThrownBy(() -> db.execute("UPDATE app_user SET display_name = 'BOB', display_name_key = 'bob'"
                + " WHERE id = '" + id(2) + "'"))
                .isInstanceOf(SQLException.class)
                .hasMessageContaining("app_user_display_name_key");
        assertThatThrownBy(() -> db.execute("UPDATE app_user SET display_name_key = NULL WHERE id = '" + id(2) + "'"))
                .isInstanceOf(SQLException.class);
    }

    @Test
    void membersFollowTheirUsers_andGuestsNamesAreTidied() throws Exception {
        Map<String, String> names = db.queryMap("SELECT id, display_name FROM participant");

        assertThat(names).containsEntry(memberId(1), "Zo\u00E9 3")
                .containsEntry(memberId(2), "Bob")
                .containsEntry(memberId(3), "Guest")
                .containsEntry(memberId(4), "Player")
                .containsEntry(memberId(5), "Player")
                .containsEntry(memberId(6), "Admin Guest")
                .containsEntry(memberId(7), "Plain Guest")
                .containsEntry(memberId(8), "Player");
    }

    /** The check of admins' names before V125, which the migration keeps names by, as it was. */
    @ParameterizedTest
    @ValueSource(strings = {"Admin Olle", "4dm1n", "the staff", "\u0410dmin"})
    void theCheckBeforeSawThese(String name) {
        assertThat(V125__display_name_keys.lookedLikeAdminBefore(name)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Olle", "st\u200Daff", "R\u00F8\u00F8t", "Adm\u0131n", "Staffan",
            "\uA4EE\uA4D3\uA4DF\uA4F2\uA4E0"})
    void theCheckBeforeMissedThese(String name) {
        assertThat(V125__display_name_keys.lookedLikeAdminBefore(name)).isFalse();
    }
}
