package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.web.server.ResponseStatusException;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The checks of the points of drawings and the eraser's sweep, and how points are stored. */
class PointValuesTests {

    static Stream<List<Double>> notPoints() {
        return Stream.of(null, List.of(), List.of(1.0), List.of(1.0, 2.0, 3.0), Arrays.asList(1.0, null),
                Collections.nCopies(BoardValidation.MAX_STROKE_VALUES + 2, 1.0));
    }

    @ParameterizedTest
    @MethodSource("notPoints")
    void aDrawingOfNoWholePoints_orOfTooMany_isRefused(List<Double> points) {
        assertThatThrownBy(() -> PointValues.requireStroke(points)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Invalid stroke points");
    }

    @Test
    void aDrawingAtTheLimitIsTaken_andAPointOffTheBoardIsNot() {
        assertThatCode(() -> PointValues.requireStroke(
                Collections.nCopies(BoardValidation.MAX_STROKE_VALUES, 1.0))).doesNotThrowAnyException();
        assertThatThrownBy(() -> PointValues.requireStroke(List.of(0.0, Double.NaN)))
                .hasMessageContaining("Coordinate out of range");
        assertThatThrownBy(() -> PointValues.requireStroke(List.of(0.0, 100_001.0)))
                .hasMessageContaining("Coordinate out of range");
    }

    @Test
    void anotherListHasItsOwnLimitAndMessage() {
        assertThatCode(() -> PointValues.require(List.of(1.0, 2.0, 3.0, 4.0), 4, "Invalid eraser path"))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> PointValues.require(List.of(1.0, 2.0, 3.0, 4.0, 5.0, 6.0), 4, "Invalid eraser path"))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Invalid eraser path");
    }

    @Test
    void pointsAreStoredRoundedToHundredths() {
        assertThat(PointValues.stored(List.of(0.001, -2.0, 70.126, 1e3))).isEqualTo("0.0,-2.0,70.13,1000.0");
    }
}
