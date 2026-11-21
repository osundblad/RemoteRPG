package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** The drags under way are kept from their first position to their final move, to put right one that never ends. */
class UnfinishedDragsTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final UnfinishedDrags drags = new UnfinishedDrags(now::get);
    private final UUID alice = UUID.randomUUID();
    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();

    private void step(UUID participant, UUID item, String socket) {
        drags.moved(participant, item, Kind.TOKEN, sessionId, mapId, socket, false);
    }

    @Test
    void aPositionUnderWayIsKept_andTheFinalMoveEndsTheDrag() {
        UUID pc = UUID.randomUUID();
        step(alice, pc, "s1");
        step(alice, pc, "s1");

        assertThat(drags.remembered()).isEqualTo(1);
        assertThat(drags.from("s1")).singleElement().satisfies(drag -> {
            assertThat(drag.itemId()).isEqualTo(pc);
            assertThat(drag.kind()).isEqualTo(Kind.TOKEN);
            assertThat(drag.sessionId()).isEqualTo(sessionId);
            assertThat(drag.mapId()).isEqualTo(mapId);
        });

        drags.moved(alice, pc, Kind.TOKEN, sessionId, mapId, "s1", true);

        assertThat(drags.remembered()).isZero();
        assertThat(drags.from("s1")).isEmpty();
    }

    @Test
    void aConnectionsDragsAreOnlyItsOwn() {
        UUID pc = UUID.randomUUID();
        UUID crate = UUID.randomUUID();
        step(alice, pc, "s1");
        step(UUID.randomUUID(), crate, "s2");

        assertThat(drags.from("s1")).extracting(UnfinishedDrags.Drag::itemId).containsExactly(pc);
        assertThat(drags.from("s2")).extracting(UnfinishedDrags.Drag::itemId).containsExactly(crate);
        assertThat(drags.from("s3")).isEmpty();
    }

    @Test
    void onlyDragsThatSentNothingForLongAreIdle() {
        UUID old = UUID.randomUUID();
        UUID lately = UUID.randomUUID();
        step(alice, old, "s1");
        now.addAndGet(20_000);
        step(alice, lately, "s1");
        now.addAndGet(15_000);

        assertThat(drags.idleFor(30_000)).extracting(UnfinishedDrags.Drag::itemId).containsExactly(old);
        // A position that comes keeps the drag going
        step(alice, old, "s1");
        assertThat(drags.idleFor(30_000)).isEmpty();
    }

    @Test
    void aDragIsEndedOnlyAsItWasFound_notOnceItWentOn() {
        UUID pc = UUID.randomUUID();
        step(alice, pc, "s1");
        UnfinishedDrags.Drag found = drags.from("s1").getFirst();
        now.addAndGet(40);
        step(alice, pc, "s1");

        assertThat(drags.end(found)).isFalse();
        assertThat(drags.remembered()).isEqualTo(1);
        assertThat(drags.end(drags.from("s1").getFirst())).isTrue();
        assertThat(drags.remembered()).isZero();
    }
}
