package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.dto.SpotDto;

import java.util.Arrays;
import java.util.List;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Copied tokens spread side by side, as far apart as the biggest needs, and never past where anything can be placed. */
class CopySpreadTests {

    @Test
    void copiesGoSideBySide() {
        assertThat(IntStream.range(0, 3).mapToObj(i -> TokenCommands.spread(100, 200, i, 3, TokenCommands.COPY_SPREAD)))
                .containsExactly(new SpotDto(100, 200), new SpotDto(180, 200), new SpotDto(260, 200));
    }

    /** The biggest token copied sets how far apart they all go: a square more for each square it is wider. */
    @ParameterizedTest
    @CsvSource({"'1', 80", "'0.5,1', 80", "'1,2', 150", "'4,1', 290"})
    void biggerTokensSpreadFurtherApart(String sizes, double step) {
        List<Token> copied = Arrays.stream(sizes.split(",")).map(size -> {
            Token token = new Token();
            token.setSize(Double.parseDouble(size));
            return token;
        }).toList();
        assertThat(TokenCommands.spreadStep(copied)).isEqualTo(step);
    }

    @ParameterizedTest
    @CsvSource({"99900, 0", "100000, 0", "99900, 100000", "-100000, 99990", "0, 0"})
    void manyCopiesNearAnEdgeStayOnTheBoard(double x, double y) {
        int count = 300;
        IntStream.range(0, count).mapToObj(i -> TokenCommands.spread(x, y, i, count, 290)).forEach(spot -> {
            assertThat(Math.abs(spot.x())).isLessThanOrEqualTo(BoardValidation.MAX_COORDINATE);
            assertThat(Math.abs(spot.y())).isLessThanOrEqualTo(BoardValidation.MAX_COORDINATE);
        });
        assertThat(IntStream.range(0, count).mapToObj(i -> TokenCommands.spread(x, y, i, count, 290)).distinct())
                .hasSize(count);
    }
}
