package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A hit location table may be rolled on in several ways (V111): each table's die becomes its one hit roll, named
 * Melee, each location's range becomes its range of that roll, and the old columns are gone.
 */
@Tag(TestTags.DOCKER)
class HitRollsMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void theDieBecomesOneMeleeRoll_andEachRangeItsRangeOfIt() throws Exception {
        db.migrate("110");
        db.execute("""
                INSERT INTO game_session (id, name, join_code, created_at, rules)
                VALUES ('00000000-0000-0000-0000-000000000001', 'Old', 'OLDCODE1', now(), '{}')
                """);
        db.execute("""
                INSERT INTO hit_location_table (id, session_id, name, die, sort_order)
                VALUES ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000001', 'Humanoid', 20,
                        0),
                       ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000001', 'Beast', 10, 1)
                """);
        db.execute("""
                INSERT INTO hit_location (id, session_id, table_id, location_number, name, roll_from, roll_to,
                                          sort_order)
                VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001',
                        '00000000-0000-0000-0000-00000000000b', 1, 'Hind legs', 1, 4, 0),
                       ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001',
                        '00000000-0000-0000-0000-00000000000b', 2, 'Head', 9, 10, 1)
                """);

        db.migrate("111");

        Map<String, String> tables = db.queryMap("SELECT name, rolls FROM hit_location_table");
        assertThat(JsonColumn.HIT_ROLLS.read(tables.get("Humanoid"))).containsExactly(new HitRoll("Melee", 20));
        assertThat(JsonColumn.HIT_ROLLS.read(tables.get("Beast"))).containsExactly(new HitRoll("Melee", 10));
        Map<String, String> locations = db.queryMap("SELECT name, rolls FROM hit_location");
        assertThat(JsonColumn.ROLL_RANGES.read(locations.get("Hind legs"))).isEqualTo(List.of(new RollRange(1, 4)));
        assertThat(JsonColumn.ROLL_RANGES.read(locations.get("Head"))).isEqualTo(List.of(new RollRange(9, 10)));
        assertThat(db.queryLong("""
                SELECT count(*) FROM information_schema.columns
                WHERE (table_name = 'hit_location_table' AND column_name = 'die')
                   OR (table_name = 'hit_location' AND column_name IN ('roll_from', 'roll_to'))
                """)).isZero();
    }
}
