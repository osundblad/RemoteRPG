package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** How often a player's token may be stopped by walls: a burst at once, then one each interval. */
class WallStopPaceTests {

    private long now = 1_000_000;
    private final WallStopPace pace = new WallStopPace(() -> now);
    private final UUID player = UUID.randomUUID();

    private void moves(int count) {
        for (int i = 0; i < count; i++) {
            pace.require(player);
        }
    }

    @Test
    void aBurstOfMovesGoesThrough_oneMoreIsRefused() {
        moves(WallStopPace.BURST);

        refused(() -> pace.require(player), HttpStatus.TOO_MANY_REQUESTS, "Moving too fast");
    }

    @Test
    void whatLooksAtTheWallsAsManyMovesDo_countsAsThatMany() {
        moves(WallStopPace.BURST - 3);

        assertThatCode(() -> pace.require(player, 3)).doesNotThrowAnyException();
        now += 2 * WallStopPace.INTERVAL_MS;
        refused(() -> pace.require(player, 3), HttpStatus.TOO_MANY_REQUESTS, "Moving too fast");
        now += WallStopPace.INTERVAL_MS;
        assertThatCode(() -> pace.require(player, 3)).doesNotThrowAnyException();
    }

    @Test
    void eachIntervalLetsOneMoreThrough() {
        moves(WallStopPace.BURST);
        now += WallStopPace.INTERVAL_MS;

        assertThatCode(() -> pace.require(player)).doesNotThrowAnyException();
        refused(() -> pace.require(player), HttpStatus.TOO_MANY_REQUESTS, "Moving too fast");
    }

    @Test
    void droppingATokenSeveralTimesASecondNeverRunsOut() {
        for (int i = 0; i < 1_000; i++) {
            pace.require(player);
            now += 150;
        }
    }

    @Test
    void aRefusedMoveCostsNothing_andOtherParticipantsHaveTheirOwnBurst() {
        moves(WallStopPace.BURST);
        for (int i = 0; i < 50; i++) {
            refused(() -> pace.require(player), HttpStatus.TOO_MANY_REQUESTS, "Moving too fast");
        }
        now += WallStopPace.INTERVAL_MS;

        assertThatCode(() -> pace.require(player)).doesNotThrowAnyException();
        UUID other = UUID.randomUUID();
        for (int i = 0; i < WallStopPace.BURST; i++) {
            pace.require(other);
        }
    }

    @Test
    void theParticipantsWhoseMovesArePaidBackAreForgotten() {
        moves(3);
        pace.require(UUID.randomUUID());
        now += 2 * WallStopPace.INTERVAL_MS;

        pace.forget();

        assertThat(pace.kept()).isEqualTo(1);
        now += WallStopPace.INTERVAL_MS;
        pace.forget();
        assertThat(pace.kept()).isZero();
        moves(WallStopPace.BURST);
    }
}
