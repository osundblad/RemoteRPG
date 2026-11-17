package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class DragRelaysTests {

    private long now = 1_000_000;
    private final DragRelays drags = new DragRelays(() -> now);
    private final UUID player = UUID.randomUUID();
    private final UUID token = UUID.randomUUID();

    @Test
    void positionsSentFasterThanTheAppDoesAreDropped() {
        assertThat(drags.allow(player, token, false)).isTrue();
        now += 5;
        assertThat(drags.allow(player, token, false)).isFalse();
        now += DragRelays.MIN_INTERVAL_MS;
        assertThat(drags.allow(player, token, false)).isTrue();
    }

    @Test
    void theAppsOwnPaceGoesThrough() {
        for (int i = 0; i < 10; i++) {
            assertThat(drags.allow(player, token, false)).isTrue();
            now += 40;
        }
    }

    @Test
    void whereTheDragEndsAlwaysGoesThrough() {
        assertThat(drags.allow(player, token, false)).isTrue();
        assertThat(drags.allow(player, token, true)).isTrue();
        // and the next drag starts afresh
        assertThat(drags.allow(player, token, false)).isTrue();
    }

    @Test
    void eachItemAndParticipantIsPacedOnItsOwn() {
        UUID otherToken = UUID.randomUUID();
        assertThat(drags.allow(player, token, false)).isTrue();
        assertThat(drags.allow(player, otherToken, false)).isTrue(); // dragging several tokens at once
        assertThat(drags.allow(UUID.randomUUID(), token, false)).isTrue();
    }

    @Test
    void theSweepForgetsDragsThatNeverEnded() {
        drags.allow(player, token, false);
        drags.sweep();
        assertThat(drags.tracked()).isEqualTo(1);

        now += DragRelays.FORGET_AFTER_MS + 1;
        drags.sweep();
        assertThat(drags.tracked()).isZero();
    }
}
