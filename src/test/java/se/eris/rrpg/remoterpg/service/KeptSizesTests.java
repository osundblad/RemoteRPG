package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What is let go of when the things kept in memory take too much: those used longest ago. */
class KeptSizesTests {

    private final KeptSizes sizes = new KeptSizes(100);
    private final UUID a = new UUID(0, 1);
    private final UUID b = new UUID(0, 2);
    private final UUID c = new UUID(0, 3);

    @Test
    void thoseUsedLongestAgoGoFirst_asManyAsNeeded() {
        assertThat(sizes.used(a, 40)).isEmpty();
        assertThat(sizes.used(b, 40)).isEmpty();
        assertThat(sizes.used(a, 40)).isEmpty(); // used again: b is the one used longest ago now

        assertThat(sizes.used(c, 40)).containsExactly(b);
        assertThat(sizes.used(b, 90)).containsExactly(a, c);
        assertThat(sizes.all()).isEqualTo(90);
    }

    @Test
    void whatTakesMoreThanAllMayIsKeptAlone() {
        sizes.used(a, 40);

        assertThat(sizes.used(b, 500)).containsExactly(a);
        assertThat(sizes.used(b, 500)).isEmpty();
        assertThat(sizes.used(c, 1)).containsExactly(b);
        assertThat(sizes.all()).isEqualTo(1);
    }

    @Test
    void whatIsForgottenCountsNoLonger_andOneThatGrowsCountsOnce() {
        sizes.used(a, 40);
        sizes.used(a, 60);
        assertThat(sizes.all()).isEqualTo(60);

        sizes.forget(a);
        sizes.forget(b); // never kept
        assertThat(sizes.all()).isZero();
        assertThat(sizes.used(c, 100)).isEmpty();
    }
}
