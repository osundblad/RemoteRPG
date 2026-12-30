package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.sql.SQLException;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Users from before display names get one: their name, numbered when it repeats, and unique ignoring case after. */
@Tag(TestTags.DOCKER)
class DisplayNameMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    private static void user(String email, String name, int minute) throws SQLException {
        db.execute("INSERT INTO app_user (id, email, name, status, admin, created_at, last_signed_in_at) VALUES"
                + " (gen_random_uuid(), " + (email == null ? "NULL" : "'" + email + "'") + ", "
                + (name == null ? "NULL" : "'" + name + "'") + ", 'APPROVED', false,"
                + " timestamp '2026-11-18 10:00' + interval '" + minute + " minutes', now())");
    }

    @Test
    void existingUsersGetUniqueNames() throws Exception {
        db.migrate("79");
        user("olle@example.com", "  Olle  ", 1);
        user("other@example.com", "olle", 2);
        user("sam@example.com", null, 3);
        user(null, null, 4);

        db.migrate("80");

        List<String> names = db.query("SELECT display_name FROM app_user ORDER BY created_at", rs -> rs.getString(1));
        assertThat(names).containsExactly("Olle", "olle 2", "sam", "Player");
        assertThatThrownBy(() -> db.execute("UPDATE app_user SET display_name = 'SAM' WHERE name IS NULL"))
                .isInstanceOf(SQLException.class);
    }
}
