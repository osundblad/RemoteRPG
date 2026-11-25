package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class VttLinesTests {

    private static List<List<Double>> joined(Segment... segments) {
        return VttLines.joined(List.of(segments)).stream()
                .map(line -> Arrays.stream(line).boxed().toList()).toList();
    }

    @Test
    void segmentsThatMeetAreOneLine_whicheverWayTheyWereDrawn() {
        assertThat(joined(new Segment(1, 0, 2, 0), new Segment(1, 0, 0, 0), new Segment(2, 0, 2, 5)))
                .containsExactly(List.of(0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 2.0, 5.0));
    }

    @Test
    void aRingEndsWhereItStarted() {
        assertThat(joined(new Segment(0, 0, 1, 0), new Segment(1, 0, 1, 1), new Segment(1, 1, 0, 0)))
                .containsExactly(List.of(0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 0.0));
    }

    @Test
    void aLineEndsWhereWallsFork_andEverySegmentIsInOne() {
        assertThat(joined(new Segment(0, 0, 1, 0), new Segment(1, 0, 2, 0), new Segment(1, 0, 1, 1)))
                .containsExactlyInAnyOrder(List.of(0.0, 0.0, 1.0, 0.0), List.of(1.0, 0.0, 2.0, 0.0),
                        List.of(1.0, 0.0, 1.0, 1.0));
    }

    @Test
    void aSegmentOnItsOwnIsALine_andTheSameTwiceIsARing() {
        assertThat(joined(new Segment(0, 0, 1, 0), new Segment(5, 5, 6, 6))).hasSize(2);
        assertThat(joined(new Segment(0, 0, 1, 0), new Segment(0, 0, 1, 0)))
                .containsExactly(List.of(0.0, 0.0, 1.0, 0.0, 0.0, 0.0));
        assertThat(joined()).isEmpty();
    }
}
