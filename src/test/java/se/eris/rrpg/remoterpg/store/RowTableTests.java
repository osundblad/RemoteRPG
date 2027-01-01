package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.store.Rows.FogStateRow;
import se.eris.rrpg.remoterpg.store.Rows.TokenStateRow;
import se.eris.rrpg.remoterpg.store.Rows.WallRow;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A table's statements and values come from its row record. */
class RowTableTests {

    private final RowTable<WallRow> walls = RowTable.of("wall", WallRow.class, "id");

    @ParameterizedTest
    @CsvSource({"originX, origin_x", "x1, x1", "totalBoxH, total_box_h", "id, id", "sessionId, session_id"})
    void columnsAreTheComponentsInSnakeCase(String component, String column) {
        assertThat(RowTable.snakeCase(component)).isEqualTo(column);
    }

    @Test
    void anUpsertReplacesEveryOtherColumn_butNotARowOfAnotherCampaign() {
        assertThat(walls.columns()).startsWith("id", "session_id", "map_id", "x1");
        assertThat(walls.upsert())
                .startsWith("insert into wall (id, session_id, map_id, x1, y1, x2, y2, kind, door_open, revealed, "
                        + "color, object_id, created_at, thickness, cap, bends, curve_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, "
                        + "?, ?, ?, ?, ?, ?, ?, ?) "
                        + "on conflict (id) do update set session_id = excluded.session_id, ")
                .endsWith(" where wall.session_id = excluded.session_id")
                .doesNotContain("id = excluded.id,");
    }

    @Test
    void anUpdateTakesTheColumnsAndThenWhatTheRowIsFoundBy() {
        RowTable<TokenStateRow> plain = RowTable.of("token_state", TokenStateRow.class, "token_id");
        UUID token = UUID.randomUUID();
        UUID state = UUID.randomUUID();
        assertThat(plain.update()).isEqualTo("update token_state set state_id = ?, turns_left = ?, sort_order = ?, "
                + "turn_of = ? where token_id = ?");
        assertThat(plain.updateValues(new TokenStateRow(token, state, 3, 1, null)))
                .containsExactly(state, 3, 1, null, token);
        assertThat(plain.updateTypes()).hasSize(5);
        assertThat(walls.update()).startsWith("update wall set session_id = ?, map_id = ?")
                .endsWith(" where id = ? and session_id = ?");
        assertThat(walls.updateTypes()).hasSize(walls.columns().size() + 1);
    }

    @Test
    void aChildTableIsWrittenByItsParent() {
        RowTable<TokenStateRow> states = RowTable.child("token_state", TokenStateRow.class, "token_id");
        assertThat(states.deleteByKey()).isEqualTo("delete from token_state where token_id = ?");
        assertThat(states.insert())
                .isEqualTo("insert into token_state (token_id, state_id, turns_left, sort_order, turn_of) "
                        + "values (?, ?, ?, ?, ?)");
        assertThat(walls.deleteByKey()).isEqualTo("delete from wall where id = ?");
    }

    /** A row is deleted only if it is the campaign's; a child row goes with its parent, which is. */
    @Test
    void aDeletionLeavesTheRowOfAnotherCampaignAlone() {
        assertThat(walls.deleteInCampaign()).isEqualTo("delete from wall where id = ? and session_id = ?");
        RowTable<TokenStateRow> states = RowTable.child("token_state", TokenStateRow.class, "token_id");
        assertThat(states.deleteInCampaign()).isEqualTo("delete from token_state where token_id = ?");
        assertThat(Kinds.GAME_SESSION.table().deleteInCampaign()).isEqualTo("delete from game_session where id = ?");
    }

    @Test
    void timesAreWrittenWithTheirOffset_andAColumnCanBeReadOrReplaced() {
        Instant now = Instant.parse("2026-11-21T10:15:30.123456Z");
        WallRow wall = new WallRow(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 0, 0, 1, 1, "WALL", false,
                false, null, null, now, "THIN", "ROUND", null, null);

        Object[] values = walls.values(wall);
        assertThat(values[12]).isEqualTo(OffsetDateTime.parse("2026-11-21T10:15:30.123456Z"));
        assertThat(walls.value(wall, "kind")).isEqualTo("WALL");
        assertThat(walls.value(wall, "thickness")).isEqualTo("THIN");
        assertThat(walls.value(wall, "cap")).isEqualTo("ROUND");
        assertThat(walls.with(wall, "color", "#ff0000").color()).isEqualTo("#ff0000");
        assertThatThrownBy(() -> walls.value(wall, "nothing")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void anUnknownKeyIsRefused() {
        assertThatThrownBy(() -> RowTable.of("wall", WallRow.class, "wall_id"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void fogRowsAreEqualByTheirBytes() {
        UUID map = UUID.randomUUID();
        Instant now = Instant.now();
        FogStateRow a = new FogStateRow(map, new byte[]{1, 2}, new byte[]{3}, new byte[]{5}, new byte[]{4}, now);
        FogStateRow b = new FogStateRow(map, new byte[]{1, 2}, new byte[]{3}, new byte[]{5}, new byte[]{4}, now);
        FogStateRow c = new FogStateRow(map, new byte[]{1, 9}, new byte[]{3}, new byte[]{5}, new byte[]{4}, now);
        FogStateRow d = new FogStateRow(map, new byte[]{1, 2}, new byte[]{3}, new byte[]{5}, null, now);
        FogStateRow e = new FogStateRow(map, new byte[]{1, 2}, new byte[]{3}, null, new byte[]{4}, now);
        assertThat(a).isEqualTo(b).hasSameHashCodeAs(b).isNotEqualTo(c).isNotEqualTo(d).isNotEqualTo(e);
    }
}
