package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.assertj.core.api.Assertions.assertThat;

/** The sessions kept before they were JSON go when they become JSON (V130), their attributes with them. */
@Tag(TestTags.DOCKER)
class SessionsAsJsonMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theSessionsKeptBefore_go() throws Exception {
        db.migrate("129");
        db.execute("INSERT INTO SPRING_SESSION (PRIMARY_ID, SESSION_ID, CREATION_TIME, LAST_ACCESS_TIME,"
                + " MAX_INACTIVE_INTERVAL, EXPIRY_TIME, PRINCIPAL_NAME) VALUES"
                + " ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 0, 0, 43200,"
                + " 9999999999999, '1234')");
        // Java serialization, as Spring Session kept attributes before (its stream header)
        db.execute("INSERT INTO SPRING_SESSION_ATTRIBUTES (SESSION_PRIMARY_ID, ATTRIBUTE_NAME, ATTRIBUTE_BYTES) VALUES"
                + " ('00000000-0000-0000-0000-000000000001', 'SPRING_SECURITY_CONTEXT', '\\xaced0005'::bytea)");

        db.migrate("130");

        assertThat(db.queryLong("SELECT count(*) FROM SPRING_SESSION")).isZero();
        assertThat(db.queryLong("SELECT count(*) FROM SPRING_SESSION_ATTRIBUTES")).isZero();
    }
}
