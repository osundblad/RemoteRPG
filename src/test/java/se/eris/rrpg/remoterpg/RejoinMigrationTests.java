package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Players that joined before rejoin keys existed get a key too, so they can use the feature. */
@Tag(TestTags.DOCKER)
class RejoinMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void existingParticipantsGetDistinctKeys() throws Exception {
        db.migrate("10");
        db.execute("INSERT INTO game_session (id, name, join_code, created_at) "
                + "VALUES ('00000000-0000-0000-0000-000000000001', 'Old', 'OLDCODE1', now())");
        db.execute("INSERT INTO participant (id, session_id, display_name, role, created_at) VALUES "
                + "(gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'GM', 'GM', now()), "
                + "(gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'Alice', 'PLAYER', now())");

        db.migrate("11");

        assertThat(db.query("SELECT count(DISTINCT rejoin_key), count(*), min(length(rejoin_key)) FROM participant",
                rs -> List.of(rs.getLong(1), rs.getLong(2), rs.getLong(3))))
                .containsExactly(List.of(2L, 2L, 64L));
    }
}
