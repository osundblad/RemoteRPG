package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.assertj.core.api.Assertions.assertThat;

/** The one notice of the home page there was before V129 stays up as a warning, as old as it was; an empty one goes. */
@Tag(TestTags.DOCKER)
class HomeNoticesMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theNoticeStaysUpAsAWarning() throws Exception {
        db.migrate("128");
        db.execute("UPDATE site_notice SET text = E'Down tonight.\\nBack at ten.',"
                + " updated_at = '2026-12-20 14:05:00+00'");

        db.migrate("129");

        assertThat(db.query("SELECT level || '|' || text || '|' || (put_up_at = '2026-12-20 14:05:00+00')"
                + " || '|' || (take_down_at IS NULL) FROM home_notice", rs -> rs.getString(1)))
                .containsExactly("WARNING|Down tonight.\nBack at ten.|true|true");
    }

    @Test
    void noNoticeStaysNone() throws Exception {
        MigrationDatabase empty = db.newDatabase();
        empty.migrate("129");

        assertThat(empty.queryLong("SELECT count(*) FROM home_notice")).isZero();
    }
}
