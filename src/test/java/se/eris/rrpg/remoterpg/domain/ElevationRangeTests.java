package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/** How far a map lets its PCs and NPCs go above and below the ground, and where they go from outside it. */
class ElevationRangeTests {

    /** A lake 3 squares deep under a sky 5 squares high. */
    private static final ElevationRange LAKE = new ElevationRange(3, 5);

    @ParameterizedTest
    @CsvSource({"-4, false", "-3, true", "0, true", "5, true", "6, false"})
    void containsFromTheDeepestToTheHighest(int elevation, boolean within) {
        assertThat(LAKE.contains(elevation)).isEqualTo(within);
    }

    @Test
    void theGroundIsAlwaysWithin_evenWhereNothingMayLeaveIt() {
        ElevationRange ground = new ElevationRange(0, 0);
        assertThat(ground.contains(0)).isTrue();
        assertThat(ground.contains(1)).isFalse();
        assertThat(ground.contains(-1)).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"-9, -3", "-2, -2", "4, 4", "9, 5"})
    void theNearestHeightWithin(int elevation, int nearest) {
        assertThat(LAKE.nearest(elevation)).isEqualTo(nearest);
    }

    /** From within the range a player goes as near as it allows; from outside it, only back toward it. */
    @ParameterizedTest
    @CsvSource({
            "0, 4, 4", "0, 9, 5", "0, -9, -3",
            "8, 9, 8", "8, 7, 7", "8, -1, -1",
            "-6, -7, -6", "-6, -5, -5", "-6, 9, 5"})
    void whereAPlayerGetsAPcThatIsSomewhere(int now, int wanted, int got) {
        assertThat(LAKE.toward(now, wanted)).isEqualTo(got);
    }

    /** Those within the old range move into the new one; those the GM put outside it stay. */
    @ParameterizedTest
    @CsvSource({"-3, -1", "5, 2", "1, 1", "0, 0", "-5, -5", "8, 8"})
    void whereAPcGoesWhenTheRangeChanges(int elevation, int after) {
        assertThat(LAKE.moved(elevation, new ElevationRange(1, 2))).isEqualTo(after);
    }

    @Test
    void aMapsRangeIsItsLimits() {
        GameMap map = new GameMap();
        map.setHighestAbove(5);
        map.setDeepestBelow(3);

        assertThat(ElevationRange.of(map)).isEqualTo(LAKE);
    }
}
