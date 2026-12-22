package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * The lines of a Universal VTT file as wall segments, in board pixels. A cave's outline may have thousands of points,
 * so points that hardly bend a line are left out: as few as fit the map's limit, from what nobody can see
 * ({@code TOLERANCES}) up to a tenth of a square.
 */
final class VttWalls {

    /** How far, in pixels, a line may come to lie from the points left out of it: the first that fits is used. */
    private static final double[] TOLERANCES = {0.5, 1, 2, 4, 7};
    /** Walls shorter than this, in pixels, are not allowed; points closer together are one. */
    private static final double SHORTEST = 1;

    /**
     * The segments of the walls, and the obstacles that are not walls already.
     *
     * @param walls         those of the obstacles there is no room for as objects too
     * @param obstacles     those there is room for as objects
     * @param obstacleWalls how many of all the walls are of obstacles
     */
    record Segments(List<Segment> walls, List<VttObstacles.Obstacle> obstacles, int obstacleWalls) {
        /** How many walls that makes: obstacles with a shape of an object's need none. */
        int count() {
            return walls.size() + obstacles.stream().mapToInt(VttWalls::wallsOf).sum();
        }
    }

    private VttWalls() {
    }

    /** How many walls the obstacle has as an object. */
    private static int wallsOf(VttObstacles.Obstacle obstacle) {
        return obstacle.shape() == null ? obstacle.segments().size() : 0;
    }

    /**
     * The segments of the lines, at most {@code room} walls if they can be simplified that far; else as simple as
     * they get, which is more. At most {@code objectRoom} obstacles are objects, first those that need no walls for it;
     * the others are walls.
     */
    static Segments segments(VttFile.Point origin, Collection<List<VttFile.Point>> walls,
                             Collection<List<VttFile.Point>> obstacles, long room, long objectRoom) {
        List<double[][]> wallLines = lines(origin, walls);
        List<double[][]> obstacleLines = lines(origin, obstacles);
        List<VttObstacles.Shape> shapes = obstacleLines.stream().map(VttObstacles::shape).toList();
        Segments result = null;
        for (double tolerance : TOLERANCES) {
            // Shared, so a stretch listed twice (as by rooms on either side of it) becomes one wall.
            Set<Segment> known = new LinkedHashSet<>();
            List<Segment> wallSegments = simplified(wallLines, tolerance, known);
            List<VttObstacles.Obstacle> found = new ArrayList<>();
            for (int i = 0; i < obstacleLines.size(); i++) {
                List<Segment> segments = simplified(Collections.singletonList(obstacleLines.get(i)), tolerance,
                        known);
                if (!segments.isEmpty()) {
                    found.add(new VttObstacles.Obstacle(shapes.get(i), segments));
                }
            }
            found.sort(Comparator.comparing(obstacle -> obstacle.shape() == null));
            List<VttObstacles.Obstacle> objects = found.stream().limit(Math.max(0, objectRoom)).toList();
            List<Segment> others = found.stream().skip(objects.size())
                    .flatMap(obstacle -> obstacle.segments().stream()).toList();
            wallSegments.addAll(others);
            result = new Segments(wallSegments, objects,
                    others.size() + objects.stream().mapToInt(VttWalls::wallsOf).sum());
            if (result.count() <= room) {
                break;
            }
        }
        return result;
    }

    /** A place of the file on the board, whose top left corner is the map's. */
    static double @NonNull [] toBoard(VttFile.@Nullable Point origin, VttFile.Point point) {
        if (point == null || point.x() == null || point.y() == null) {
            throw Errors.badRequest("The file has a point without a place");
        }
        double x = (point.x() - (origin == null || origin.x() == null ? 0 : origin.x())) * SQUARE;
        double y = (point.y() - (origin == null || origin.y() == null ? 0 : origin.y())) * SQUARE;
        BoardValidation.requireCoordinate(x);
        BoardValidation.requireCoordinate(y);
        return new double[]{BoardValidation.round(x), BoardValidation.round(y)};
    }

    private static @NonNull List<double[][]> lines(VttFile.Point origin,
                                                   @Nullable Collection<List<VttFile.Point>> lines) {
        return lines == null ? List.of() : lines.stream()
                .filter(Objects::nonNull)
                .map(line -> welded(line.stream().map(point -> toBoard(origin, point)).toList()))
                .toList();
    }

    /** The points without those closer than {@link #SHORTEST} to the one before; the line's ends stay where they are. */
    private static double @NonNull [][] welded(List<double[]> points) {
        List<double[]> kept = new ArrayList<>();
        for (int i = 0; i < points.size(); i++) {
            double[] point = points.get(i);
            boolean close = !kept.isEmpty() && distance(kept.getLast(), point) < SHORTEST;
            if (close && i == points.size() - 1 && kept.size() > 1) {
                kept.removeLast();
                close = false;
            }
            if (!close) {
                kept.add(point);
            }
        }
        return kept.toArray(double[][]::new);
    }

    private static List<Segment> simplified(List<double[][]> lines, double tolerance, Set<Segment> known) {
        List<Segment> segments = new ArrayList<>();
        for (double[][] line : lines) {
            BitSet kept = kept(line, tolerance);
            int from = 0;
            for (int to = kept.nextSetBit(1); to > 0; to = kept.nextSetBit(to + 1)) {
                double[] a = line[from];
                double[] b = line[to];
                from = to;
                Segment segment = new Segment(a[0], a[1], b[0], b[1]);
                if (distance(a, b) >= SHORTEST && !known.contains(new Segment(b[0], b[1], a[0], a[1]))
                        && known.add(segment)) {
                    segments.add(segment);
                }
            }
        }
        return segments;
    }

    /**
     * Which points of the line to keep (Ramer-Douglas-Peucker): between two kept ones, the one farthest from the line
     * between them, if it is farther than {@code tolerance}. Not recursive, as a line may have very many points.
     */
    private static BitSet kept(double[][] line, double tolerance) {
        BitSet kept = new BitSet(line.length);
        if (line.length < 2) {
            return kept;
        }
        kept.set(0);
        kept.set(line.length - 1);
        Deque<int[]> stretches = new ArrayDeque<>();
        stretches.push(new int[]{0, line.length - 1});
        while (!stretches.isEmpty()) {
            int[] stretch = stretches.pop();
            int farthest = -1;
            double most = tolerance;
            for (int i = stretch[0] + 1; i < stretch[1]; i++) {
                double distance = distance(line[i], line[stretch[0]], line[stretch[1]]);
                if (distance > most) {
                    most = distance;
                    farthest = i;
                }
            }
            if (farthest > 0) {
                kept.set(farthest);
                stretches.push(new int[]{stretch[0], farthest});
                stretches.push(new int[]{farthest, stretch[1]});
            }
        }
        return kept;
    }

    /** How far {@code point} is from the nearest point of the segment from {@code a} to {@code b}. */
    static double distance(double[] point, double[] a, double[] b) {
        double dx = b[0] - a[0];
        double dy = b[1] - a[1];
        double length = dx * dx + dy * dy;
        double t = length == 0 ? 0
                : Math.clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length, 0.0, 1.0);
        return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy);
    }

    /** How far apart the points {@code a} and {@code b} are. */
    static double distance(double[] a, double[] b) {
        return Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
}
