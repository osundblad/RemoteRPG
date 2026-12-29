package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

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

    /** The database reads all of the tables' text to tell. */
    @Test
    void thoseWhoWantItAtTheSameTimeShareOneAnswer_alsoWhenItFails() {
        CountDownLatch goOn = new CountDownLatch(1);
        AtomicInteger begun = new AtomicInteger();
        TableSizes slow = new TableSizes(_ -> {
            int time = begun.incrementAndGet();
            try {
                goOn.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            if (time == 1) {
                throw new IllegalStateException("away");
            }
            return 7;
        }, changes);
        List<Thread> asking = new ArrayList<>();
        List<String> answers = Collections.synchronizedList(new ArrayList<>());
        for (int i = 0; i < 4; i++) {
            asking.add(Thread.ofPlatform().start(() -> {
                try {
                    answers.add("" + slow.of(coast));
                } catch (IllegalStateException e) {
                    answers.add(e.getMessage());
                }
            }));
        }
        await().until(() -> asking.stream().allMatch(thread -> thread.getState() == Thread.State.WAITING));
        assertThat(begun).hasValue(1);

        goOn.countDown();
        await().until(() -> answers.size() == 4);
        assertThat(answers).containsOnly("away");
        assertThat(slow.of(coast)).as("asked again after a failure").isEqualTo(7);
        assertThat(slow.of(coast)).isEqualTo(7);
        assertThat(begun).hasValue(2);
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
