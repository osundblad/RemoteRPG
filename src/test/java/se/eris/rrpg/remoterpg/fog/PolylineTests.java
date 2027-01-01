package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PolylineTests {

    /** 100 right, 50 down, 50 left: 200 long. */
    private static final Polyline BENT = Polyline.of(0, 0, new double[]{100, 0, 100, 50}, 50, 50);

    @Test
    void isMadeOfALineMoreThanItHasBends() {
        assertThat(BENT.lines()).containsExactly(new Segment(0, 0, 100, 0), new Segment(100, 0, 100, 50),
                new Segment(100, 50, 50, 50));
        assertThat(BENT.length()).isEqualTo(200);
        assertThat(BENT.bends()).containsExactly(100, 0, 100, 50);
        assertThat(Polyline.of(0, 0, new double[0], 10, 0).bends()).isEmpty();
    }

    @Test
    void aPieceRunsRoundTheBendsWithinIt() {
        assertThat(BENT.between(0.25, 0.625).lines()).containsExactly(new Segment(50, 0, 100, 0),
                new Segment(100, 0, 100, 25));
        assertThat(BENT.between(0.5, 0.75).lines()).containsExactly(new Segment(100, 0, 100, 50));
        assertThat(BENT.between(0, 1)).isEqualTo(BENT);
    }
}
