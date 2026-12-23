package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.BoardPoint;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/** The ways PCs went wait for the next recalculation, looked along from spots near enough one another, not too many. */
class PassedWaysTests {

    private static final BoardPoint START = new BoardPoint(0, 0);
    private static final BoardPoint CORNER = new BoardPoint(100, 0);
    private static final BoardPoint END = new BoardPoint(100, 100);

    private final PassedWays passed = new PassedWays();
    private final UUID map = UUID.randomUUID();

    @Test
    void theSpotsLieAlongEveryLeg_noFurtherApartThanAStep() {
        List<BoardPoint> spots = PassedWays.spotsAlong(List.of(START, CORNER, END), 100);

        assertThat(spots).startsWith(START).endsWith(END).hasSize(7);
        assertThat(spots).allMatch(p -> p.y() == 0 || p.x() == 100);
        for (int i = 1; i < spots.size(); i++) {
            assertThat(spots.get(i - 1).distanceTo(spots.get(i))).isLessThanOrEqualTo(PassedWays.STEP);
        }
    }

    @Test
    void aLongWayIsLookedAlongFromNoMoreSpotsThanThereIsRoomFor() {
        List<BoardPoint> spots = PassedWays.spotsAlong(List.of(START, new BoardPoint(100_000, 0)), 5);

        assertThat(spots).extracting(BoardPoint::x).containsExactly(0.0, 25_000.0, 50_000.0, 75_000.0, 100_000.0);
        assertThat(PassedWays.spotsAlong(List.of(START, END), 1)).isEmpty();
    }

    @Test
    void aWayThatGoesNowhereHasNoSpots() {
        assertThat(PassedWays.spotsAlong(List.of(START, START), 100)).isEmpty();
        assertThat(PassedWays.spotsAlong(List.of(START), 100)).isEmpty();
    }

    @Test
    void aSpotPassedTwiceIsNoTrouble() {
        assertThat(PassedWays.spotsAlong(List.of(START, START, new BoardPoint(70, 0)), 100))
                .extracting(BoardPoint::x).satisfiesExactly(x -> assertThat(x).isZero(),
                        x -> assertThat(x).isCloseTo(35, within(1e-9)), x -> assertThat(x).isEqualTo(70));
    }

    @Test
    void theWaysOfAMapWaitUntilTaken_withRoomForSoManySpotsInAll() {
        List<BoardPoint> longWay = List.of(START, new BoardPoint(10_000_000, 0));
        passed.add(map, null, List.of(START, CORNER, END));
        passed.add(map, null, longWay);
        passed.add(map, null, longWay); // no room left

        assertThat(passed.take(UUID.randomUUID())).isEmpty();
        List<PassedWays.Way> ways = passed.take(map);
        assertThat(ways).hasSize(2);
        assertThat(ways.stream().mapToInt(w -> w.spots().size()).sum()).isEqualTo(PassedWays.MAX_SPOTS);
        assertThat(passed.take(map)).isEmpty();
    }
}
