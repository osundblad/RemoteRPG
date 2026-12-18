package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * The checks of the flat lists of points (x0, y0, x1, y1, ...) that commands and archives bring, for drawings and the
 * eraser's sweep, and how points are stored (see {@link se.eris.rrpg.remoterpg.dto.Points#parse}).
 */
final class PointValues {

    private PointValues() {
    }

    /** Checks the points of a drawing: one at least, and at most {@link BoardValidation#MAX_STROKE_VALUES} numbers. */
    static void requireStroke(List<Double> points) {
        require(points, BoardValidation.MAX_STROKE_VALUES, "Invalid stroke points");
    }

    /**
     * Checks a list of points: whole points, one at least and at most {@code maxValues} numbers, none missing, else
     * {@code invalid} is the message; and then that each number is a coordinate on the board.
     */
    static void require(List<Double> points, int maxValues, String invalid) {
        if (points == null || points.size() < 2 || points.size() % 2 != 0 || points.size() > maxValues
                || points.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest(invalid);
        }
        points.forEach(BoardValidation::requireCoordinate);
    }

    /** The points as they are stored, "x0,y0,x1,y1,...", each rounded as {@link BoardValidation#round} does. */
    static @NonNull String stored(List<Double> points) {
        return points.stream().map(d -> Double.toString(BoardValidation.round(d))).collect(Collectors.joining(","));
    }
}
