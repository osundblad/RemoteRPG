package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The sizes of projects' tables are asked of the database once for each change of a project. */
class TableSizesTests {

    private final UUID coast = UUID.randomUUID();
    private final UUID hills = UUID.randomUUID();
    private final Map<UUID, Long> stored = new HashMap<>(Map.of(coast, 10L, hills, 5L));
    private final List<UUID> asked = new ArrayList<>();
    private final TableProjectChanges changes = new TableProjectChanges();
    private final TableSizes sizes = new TableSizes(id -> {
        asked.add(id);
        return stored.getOrDefault(id, 0L);
    }, changes);

    @Test
    void aProjectIsAskedForAgainOnlyOnceItChanged() {
        assertThat(sizes.of(List.of(coast, hills))).isEqualTo(15);
        assertThat(sizes.of(List.of(hills, coast))).isEqualTo(15);
        assertThat(asked).containsExactly(coast, hills);

        stored.put(coast, 20L);
        changes.changed(coast);

        assertThat(sizes.of(List.of(coast, hills))).isEqualTo(25);
        assertThat(asked).containsExactly(coast, hills, coast);
    }

    @Test
    void aSizeReadWhileTheProjectChangedIsNotKept() {
        TableSizes changing = new TableSizes(id -> {
            asked.add(id);
            if (asked.size() == 1) {
                changes.changed(id);
            }
            return 1;
        }, changes);

        changing.of(List.of(coast));
        changing.of(List.of(coast));
        changing.of(List.of(coast));

        assertThat(asked).hasSize(2);
    }
}
