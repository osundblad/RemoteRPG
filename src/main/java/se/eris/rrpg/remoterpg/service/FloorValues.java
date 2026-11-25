package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.MapFloor;

import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * The limits of floors, and the checks of the values that come with one, from the board or an archive: they are set on the
 * floor once they have all passed.
 */
final class FloorValues {

    static final int MAX_FLOORS_PER_MAP = 500;
    /** The most corners of all floors on a map together, which is what drawing and fogging them costs. */
    static final int MAX_CORNERS_PER_MAP = 20_000;
    static final int MIN_CORNERS = 3;
    static final int MAX_CORNERS = 200;
    static final double MIN_TILE_SQUARES = 0.25;
    static final double MAX_TILE_SQUARES = 40;
    static final double MAX_SOFT_EDGE = 10;
    /** The smallest area, in map pixels: a tenth of a square by a tenth. */
    private static final double MIN_AREA = (SQUARE / 10.0) * (SQUARE / 10.0);

    private FloorValues() {
    }

    /** Sets everything on the floor but its picture, which the caller has checked. */
    static void set(MapFloor floor, String name, List<Double> points, double tileSquares, double rotation,
                    double offsetX, double offsetY, double softEdge, double opacity) {
        String checkedName = name(name);
        String checkedPoints = points(points);
        within(tileSquares, MIN_TILE_SQUARES, MAX_TILE_SQUARES, "A repeat of the texture");
        within(softEdge, 0, MAX_SOFT_EDGE, "A soft edge");
        if (!Double.isFinite(rotation)) {
            throw Errors.badRequest("Rotation out of range");
        }
        BoardValidation.requireCoordinate(offsetX);
        BoardValidation.requireCoordinate(offsetY);
        double checkedOpacity = BoardValidation.opacity(opacity);
        floor.setName(checkedName);
        floor.setPoints(checkedPoints);
        floor.setTileSquares(BoardValidation.round(tileSquares));
        floor.setRotation(BoardValidation.rotation(rotation));
        floor.setOffsetX(BoardValidation.round(offsetX));
        floor.setOffsetY(BoardValidation.round(offsetY));
        floor.setSoftEdge(BoardValidation.round(softEdge));
        floor.setOpacity(checkedOpacity);
    }

    /** How many corners a floor with these stored points has. */
    static int corners(String points) {
        return (int) (points.chars().filter(c -> c == ',').count() + 1) / 2;
    }

    private static String name(String name) {
        String trimmed = name == null ? "" : name.strip();
        if (trimmed.isEmpty() || trimmed.length() > 50) {
            throw Errors.badRequest("Floor name must be 1-50 characters");
        }
        return trimmed;
    }

    private static void within(double value, double min, double max, String what) {
        if (!Double.isFinite(value) || value < min || value > max) {
            throw Errors.badRequest(what + " must be between " + BoardValidation.round(min) + " and " + (int) max
                    + " squares");
        }
    }

    /** The corners as they are stored, when they make a polygon whose sides do not cross. */
    private static String points(List<Double> points) {
        if (points == null || points.size() % 2 != 0 || points.size() > 2 * MAX_CORNERS
                || points.size() < 2 * MIN_CORNERS || points.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("A floor must have " + MIN_CORNERS + " to " + MAX_CORNERS + " corners");
        }
        points.forEach(BoardValidation::requireCoordinate);
        double[] polygon = points.stream().mapToDouble(BoardValidation::round).toArray();
        if (Math.abs(area(polygon)) < MIN_AREA) {
            throw Errors.badRequest("The floor is too small");
        }
        if (crossesItself(polygon)) {
            throw Errors.badRequest("The sides of a floor may not cross");
        }
        return points.stream().map(d -> Double.toString(BoardValidation.round(d))).collect(Collectors.joining(","));
    }

    private static double area(double[] polygon) {
        double sum = 0;
        for (int i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
            sum += polygon[j] * polygon[i + 1] - polygon[i] * polygon[j + 1];
        }
        return sum / 2;
    }

    /** Whether two sides cross, rather than only touch. */
    static boolean crossesItself(double[] polygon) {
        int corners = polygon.length / 2;
        for (int a = 0; a < corners; a++) {
            for (int b = a + 2; b < corners; b++) {
                if ((b + 1) % corners != a && cross(polygon, a, (a + 1) % corners, b, (b + 1) % corners)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean cross(double[] p, int a, int b, int c, int d) {
        return sides(p, a, b, c, d) && sides(p, c, d, a, b);
    }

    /** Whether corners c and d lie strictly on different sides of the line through a and b. */
    private static boolean sides(double[] p, int a, int b, int c, int d) {
        return side(p, a, b, c) * side(p, a, b, d) < 0;
    }

    private static double side(double[] p, int a, int b, int c) {
        return Math.signum((p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1])
                - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]));
    }
}
