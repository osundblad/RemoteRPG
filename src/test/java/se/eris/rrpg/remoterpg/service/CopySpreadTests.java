package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.dto.SpotDto;

import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Copied tokens spread side by side, and never past where anything can be placed. */
class CopySpreadTests {

    @Test
    void copiesGoSideBySide() {
        assertThat(IntStream.range(0, 3).mapToObj(i -> TokenCommands.spread(100, 200, i, 3)))
                .containsExactly(new SpotDto(100, 200), new SpotDto(180, 200), new SpotDto(260, 200));
    }

    @ParameterizedTest
    @CsvSource({"99900, 0", "100000, 0", "99900, 100000", "-100000, 99990", "0, 0"})
    void manyCopiesNearAnEdgeStayOnTheBoard(double x, double y) {
        int count = 300;
        IntStream.range(0, count).mapToObj(i -> TokenCommands.spread(x, y, i, count)).forEach(spot -> {
            assertThat(Math.abs(spot.x())).isLessThanOrEqualTo(BoardValidation.MAX_COORDINATE);
            assertThat(Math.abs(spot.y())).isLessThanOrEqualTo(BoardValidation.MAX_COORDINATE);
        });
        assertThat(IntStream.range(0, count).mapToObj(i -> TokenCommands.spread(x, y, i, count)).distinct())
                .hasSize(count);
    }
}
