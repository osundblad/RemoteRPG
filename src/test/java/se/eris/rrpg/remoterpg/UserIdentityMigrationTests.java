package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The users from before Discord and Telegram sign-in keep signing in with Google, as one of their ways. */
@Tag(TestTags.DOCKER)
class UserIdentityMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void everyGoogleUserGetsAGoogleIdentity() throws Exception {
        db.migrate("78");
        db.execute("INSERT INTO app_user (id, google_sub, email, name, status, admin, created_at, last_signed_in_at)"
                + " VALUES ('00000000-0000-0000-0000-0000000000a1', 'sub-1', 'olle@example.com', 'Olle',"
                + " 'APPROVED', false, now(), now())");

        db.migrate("79");

        assertThat(db.query("SELECT user_id, provider, subject, email, email_verified, name FROM user_identity",
                rs -> List.of(rs.getString("user_id"), rs.getString("provider"), rs.getString("subject"),
                        rs.getString("email"), rs.getBoolean("email_verified"))))
                .containsExactly(List.of("00000000-0000-0000-0000-0000000000a1", "GOOGLE", "sub-1",
                        "olle@example.com", false));
        assertThat(db.queryLong("SELECT count(*) FROM information_schema.columns"
                + " WHERE table_name = 'app_user' AND column_name = 'google_sub'")).isZero();
        // Someone who signs in only with Telegram has no email.
        db.execute("INSERT INTO app_user (id, email, name, status, admin, created_at, last_signed_in_at)"
                + " VALUES (gen_random_uuid(), NULL, 'Tg', 'PENDING', false, now(), now())");
    }
}
