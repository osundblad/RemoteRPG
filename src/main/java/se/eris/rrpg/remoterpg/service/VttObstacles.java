package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.BoardGrid;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The obstacles of a Universal VTT file (pillars, furniture) as objects that block the view. The format has only their
 * outlines, and the file's picture shows them, so the objects show nothing themselves. A rectangle or a disc blocks the
 * view as an object does: it is in view once one of its sides is, and a light in it shines out. One of any other shape, which
 * an object cannot have, gets its outline as walls of its own.
 */
final class VttObstacles {

    /** See-through: drawn as nothing. */
    static final String COLOR = VttLights.COLOR;
    private static final String NAME = "Obstacle";
    /** How far, in pixels, a point may be from the line between its neighbours for it not to be a corner. */
    private static final double STRAIGHT = 0.5;
    /** How far, as a part of the radius (or a pixel, if that is more), a disc's corners may be from its edge. */
    private static final double UNEVEN = 0.05;
    /** The most the cosine of a rectangle's corner may be, about one degree off. */
    private static final double ASKEW = 0.02;
    /** The fewest corners of a disc: an octagon. */
    private static final int DISC_CORNERS = 8;
    /** The most, in radians, from one corner of a disc to the next. */
    private static final double DISC_STEP = Math.toRadians(50);

    /** A rectangle or a disc: its centre in board pixels, its size in squares, and how it is turned, in degrees. */
    record Shape(double x, double y, double width, double height, double rotation, boolean round) {
    }

    /** An obstacle, as a shape an object can have (null for any other), and as the segments of its outline. */
    record Obstacle(Shape shape, List<Segment> segments) {
    }

    private VttObstacles() {
    }

    /** Whether the object is nothing but an obstacle: it shows nothing, gives no light, and blocks the view or has walls. */
    static boolean isOnlyObstacle(MapObject object, boolean hasWalls) {
        return object.showsNothing() && object.getLight() == null && !object.isDarkness()
                && (object.isBlocksVision() || hasWalls);
    }

    /** The obstacle on the map. The walls of one without a shape are not the object's yet. */
    static MapObject object(GameMap map, Obstacle obstacle, int stackOrder) {
        Shape shape = obstacle.shape() == null ? box(obstacle.segments()) : obstacle.shape();
        MapObject object = new MapObject(map.getSessionId(), map.getId(), NAME, null, BoardValidation.round(shape.x()),
                BoardValidation.round(shape.y()), BoardValidation.objectSize(shape.width()),
                BoardValidation.objectSize(shape.height()), stackOrder);
        object.setRound(shape.round());
        object.setRotation(shape.rotation());
        object.setColor(COLOR);
        object.setLocked(true);
        object.setBlocksVision(obstacle.shape() != null);
        return object;
    }

    /** What the line encloses as the shape of an object, when it is one: closed, and a rectangle or a disc. */
    static @Nullable Shape shape(double[][] line) {
        if (line.length < 5 || distance(line[0], line[line.length - 1]) >= 1) {
            return null;
        }
        List<double[]> corners = corners(Arrays.asList(line).subList(0, line.length - 1));
        Shape shape = corners.size() == 4 ? rectangle(corners) : corners.size() >= DISC_CORNERS ? disc(corners) : null;
        return shape != null && isSize(shape.width()) && isSize(shape.height()) ? shape : null;
    }

    private static boolean isSize(double squares) {
        return squares >= BoardValidation.MIN_OBJECT_SIZE && squares <= BoardValidation.MAX_OBJECT_SIZE;
    }

    /** The points of a ring where it bends. */
    private static List<double[]> corners(List<double[]> ring) {
        List<double[]> corners = new ArrayList<>(ring);
        for (int i = 0; i < corners.size() && corners.size() > 3; ) {
            double[] before = corners.get((i + corners.size() - 1) % corners.size());
            double[] after = corners.get((i + 1) % corners.size());
            if (VttWalls.distance(corners.get(i), before, after) <= STRAIGHT) {
                corners.remove(i);
            } else {
                i++;
            }
        }
        return corners;
    }

    private static @Nullable Shape rectangle(List<double[]> c) {
        double[][] sides = new double[4][];
        for (int i = 0; i < 4; i++) {
            double[] a = c.get(i);
            double[] b = c.get((i + 1) % 4);
            sides[i] = new double[]{b[0] - a[0], b[1] - a[1]};
        }
        for (int i = 0; i < 4; i++) {
            double[] u = sides[i];
            double[] v = sides[(i + 1) % 4];
            if (Math.abs(u[0] * v[0] + u[1] * v[1]) > ASKEW * length(u) * length(v)) {
                return null;
            }
        }
        double width = (length(sides[0]) + length(sides[2])) / 2 / BoardGrid.SQUARE;
        double height = (length(sides[1]) + length(sides[3])) / 2 / BoardGrid.SQUARE;
        // Turned as little as it can be: a quarter turn is the same as its sides the other way round.
        double degrees = Math.round(Math.toDegrees(Math.atan2(sides[0][1], sides[0][0])) * 10) / 10.0;
        long quarters = Math.round(degrees / 90);
        double rotation = Math.round((degrees - quarters * 90) * 10) / 10.0;
        double x = c.stream().mapToDouble(p -> p[0]).sum() / 4;
        double y = c.stream().mapToDouble(p -> p[1]).sum() / 4;
        return new Shape(x, y, quarters % 2 == 0 ? width : height, quarters % 2 == 0 ? height : width,
                rotation < 0 ? rotation + 360 : rotation, false);
    }

    /** Corners all round a centre, in order, about as far from it and not far apart. */
    private static @Nullable Shape disc(List<double[]> c) {
        double area = 0;
        double x = 0;
        double y = 0;
        for (int i = 0; i < c.size(); i++) {
            double[] a = minus(c.get(i), c.getFirst());
            double[] b = minus(c.get((i + 1) % c.size()), c.getFirst());
            double cross = a[0] * b[1] - b[0] * a[1];
            area += cross;
            x += (a[0] + b[0]) * cross;
            y += (a[1] + b[1]) * cross;
        }
        if (Math.abs(area) < 1) {
            return null;
        }
        double[] centre = {c.getFirst()[0] + x / (3 * area), c.getFirst()[1] + y / (3 * area)};
        double radius = c.stream().mapToDouble(p -> distance(p, centre)).average().orElse(0);
        double turned = 0;
        for (int i = 0; i < c.size(); i++) {
            double[] a = minus(c.get(i), centre);
            double[] b = minus(c.get((i + 1) % c.size()), centre);
            double step = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
            if (Math.abs(length(a) - radius) > Math.max(1, UNEVEN * radius) || Math.abs(step) > DISC_STEP
                    || step * area <= 0) {
                return null;
            }
            turned += Math.abs(step);
        }
        double size = 2 * radius / BoardGrid.SQUARE;
        return turned < 2 * Math.PI + 0.01 ? new Shape(centre[0], centre[1], size, size, 0, true) : null;
    }

    /** The box round the segments, as far as an object can be so small or large. */
    private static @NonNull Shape box(List<Segment> segments) {
        double left = Double.POSITIVE_INFINITY;
        double top = Double.POSITIVE_INFINITY;
        double right = Double.NEGATIVE_INFINITY;
        double bottom = Double.NEGATIVE_INFINITY;
        for (Segment s : segments) {
            left = Math.min(left, Math.min(s.x1(), s.x2()));
            top = Math.min(top, Math.min(s.y1(), s.y2()));
            right = Math.max(right, Math.max(s.x1(), s.x2()));
            bottom = Math.max(bottom, Math.max(s.y1(), s.y2()));
        }
        return new Shape((left + right) / 2, (top + bottom) / 2, size(right - left), size(bottom - top), 0, false);
    }

    private static double size(double pixels) {
        return Math.clamp(pixels / BoardGrid.SQUARE, BoardValidation.MIN_OBJECT_SIZE, BoardValidation.MAX_OBJECT_SIZE);
    }

    private static double @NonNull [] minus(double[] a, double[] b) {
        return new double[]{a[0] - b[0], a[1] - b[1]};
    }

    private static double length(double[] v) {
        return Math.hypot(v[0], v[1]);
    }

    private static double distance(double[] a, double[] b) {
        return length(minus(a, b));
    }
}
