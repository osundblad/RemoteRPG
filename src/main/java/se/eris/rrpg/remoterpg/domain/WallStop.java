package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.List;
import java.util.function.UnaryOperator;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where a token dragged across walls stops, on a map whose walls stop the players' tokens
 * ({@link GameMap#isWallsStopTokens()}). The token's centre goes in a straight line from where it is to where it was
 * let go; at the first wall on the way it stops at the last spot its map's {@link TokenSnap} lets it land on before that
 * wall, or, where tokens go anywhere, its own radius short of it. A move is never refused: at worst the token stays
 * where it is. A way that comes within {@link #TOUCH} of a wall meets it, so a player's token never comes to rest on a
 * wall, nor slips past one at a corner; only a token whose centre is on a wall already (as the GM may put it) may
 * leave it either way.
 */
public final class WallStop {

    /** How far back from the wall, in board pixels, each spot tried for the stop lies from the one before. */
    private static final double STEP_BACK = SQUARE / 10.0;

    /**
     * How many spots back from the wall are tried for the stop (six squares' worth) before the token stays where it
     * was: a token of any size finds one well within that, and each try looks at every wall of the map.
     */
    static final int MAX_TRIES = 60;

    /**
     * How near a wall, in board pixels, counts as on it: a way that comes this near meets the wall, and a token whose
     * centre is this near one may leave it either way. Far more than the rounding of the sums, far less than anything
     * seen.
     */
    static final double TOUCH = 0.001;

    private WallStop() {
    }

    /** Whether the wall stops a token: walls, closed doors, secret doors not found, and windows, open or not. */
    public static boolean blocks(Wall wall) {
        return wall.getKind() == WallKind.WINDOW || wall.blocksVision();
    }

    /** The lines of the walls that stop tokens, of those given. */
    public static @NonNull List<Segment> stopping(List<Wall> walls) {
        return walls.stream().filter(WallStop::blocks).map(Wall::segment).toList();
    }

    /**
     * Where a token of {@code size} going from {@code from} to {@code to} (where it lands, already snapped) stops on a
     * grid of {@code shape} under {@code snap}: {@code to} when no wall of {@code walls} is in the way.
     */
    public static @NonNull BoardPoint stop(GridShape shape, TokenSnap snap, double size, BoardPoint from, BoardPoint to,
                                           List<Segment> walls) {
        return stop(shape, snap, size, from, to, walls, UnaryOperator.identity());
    }

    /**
     * As {@link #stop(GridShape, TokenSnap, double, BoardPoint, BoardPoint, List)}, with each spot tried kept where
     * tokens may be by {@code keep} (the board's edges) before it is checked against the walls.
     */
    public static @NonNull BoardPoint stop(GridShape shape, TokenSnap snap, double size, BoardPoint from, BoardPoint to,
                                           List<Segment> walls, UnaryOperator<BoardPoint> keep) {
        double hit = firstHit(from, to, walls);
        if (hit < 0) {
            return to;
        }
        double length = Math.hypot(to.x() - from.x(), to.y() - from.y());
        double atWall = hit * length;
        if (snap == TokenSnap.FREE) {
            double back = Math.max(0, atWall - size * SQUARE / 2);
            BoardPoint stop = along(from, to, back / length);
            // Rounding may put a stop very near the wall on its far side: then it stays where it was.
            return firstHit(from, stop, walls) < 0 ? stop : from;
        }
        double d = atWall;
        for (int tries = 0; tries < MAX_TRIES && d > 0; tries++, d -= STEP_BACK) {
            BoardPoint near = along(from, to, d / length);
            BoardPoint spot = keep.apply(snap.snap(shape, near.x(), near.y(), size));
            if (firstHit(from, spot, walls) < 0) {
                return spot;
            }
        }
        return from;
    }

    /**
     * Where a token of {@code size} going from {@code from} by each spot of {@code path} in turn (where it lands,
     * already snapped, the waypoints first and where it was let go last) stops: each leg goes straight, as
     * {@link #stop} has it, and the first leg a wall stops ends the way there. The last spot when no wall is in the way;
     * {@code from} when the path is empty.
     */
    public static @NonNull BoardPoint stopAlong(GridShape shape, TokenSnap snap, double size, BoardPoint from,
                                                List<BoardPoint> path, List<Segment> walls) {
        return stopAlong(shape, snap, size, from, path, walls, UnaryOperator.identity());
    }

    /** As {@link #stopAlong(GridShape, TokenSnap, double, BoardPoint, List, List)}, each spot tried kept by {@code keep}. */
    public static @NonNull BoardPoint stopAlong(GridShape shape, TokenSnap snap, double size, BoardPoint from,
                                                List<BoardPoint> path, List<Segment> walls,
                                                UnaryOperator<BoardPoint> keep) {
        BoardPoint at = from;
        for (BoardPoint next : path) {
            if (firstHit(at, next, walls) >= 0) {
                return stop(shape, snap, size, at, next, walls, keep);
            }
            at = next;
        }
        return at;
    }

    /**
     * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}; -1 when it
     * meets none. It meets a wall when it crosses it (from one side of the wall's line to the other between its ends,
     * told by the signs) or comes within {@link #TOUCH} of it anywhere: at {@code to}, at a wall's end, or going along
     * its line. A wall within {@code TOUCH} of {@code from} does not count: the token is on it and may leave it either
     * way. So a way that ends near a wall, or passes a corner however closely, meets it, whatever the rounding.
     */
    static double firstHit(BoardPoint from, BoardPoint to, List<Segment> walls) {
        double dx = to.x() - from.x();
        double dy = to.y() - from.y();
        if (dx == 0 && dy == 0) {
            return -1;
        }
        Segment way = new Segment(from.x(), from.y(), to.x(), to.y());
        double first = -1;
        for (Segment wall : walls) {
            if (distance(wall, from.x(), from.y()) <= TOUCH) {
                continue; // on the wall already: it may leave it either way
            }
            double t = meets(way, wall);
            if (t >= 0 && (first < 0 || t < first)) {
                first = t;
            }
        }
        return first;
    }

    /** How far along {@code way} (0 to 1) it first meets {@code wall}, its start not on it; -1 when it does not. */
    private static double meets(Segment way, Segment wall) {
        double fromSide = side(wall, way.x1(), way.y1());
        double toSide = side(wall, way.x2(), way.y2());
        double end1 = side(way, wall.x1(), wall.y1());
        double end2 = side(way, wall.x2(), wall.y2());
        if (fromSide != 0 && toSide != 0 && (fromSide > 0) != (toSide > 0) && end1 != 0 && end2 != 0
                && (end1 > 0) != (end2 > 0)) {
            return fromSide / (fromSide - toSide); // crosses it between its ends
        }
        // Otherwise it meets the wall only by coming within TOUCH of it: at its end, or at one of the wall's ends.
        double t = distance(wall, way.x2(), way.y2()) <= TOUCH ? 1 : -1;
        for (double[] end : new double[][] {{wall.x1(), wall.y1()}, {wall.x2(), wall.y2()}}) {
            if (distance(way, end[0], end[1]) <= TOUCH) {
                double at = Math.clamp(projection(way, end[0], end[1]), 0, 1);
                t = t < 0 ? at : Math.min(t, at);
            }
        }
        return t;
    }

    /** Which side of the line of {@code s} the point is on, by the sign: 0 on the line. */
    private static double side(Segment s, double x, double y) {
        return (s.x2() - s.x1()) * (y - s.y1()) - (s.y2() - s.y1()) * (x - s.x1());
    }

    /** How far along {@code s} (0 at its start, 1 at its end) the point nearest {@code (x, y)} on its line is. */
    private static double projection(Segment s, double x, double y) {
        double sx = s.x2() - s.x1();
        double sy = s.y2() - s.y1();
        double length2 = sx * sx + sy * sy;
        return length2 == 0 ? 0 : ((x - s.x1()) * sx + (y - s.y1()) * sy) / length2;
    }

    /** How far {@code (x, y)} is from the nearest point of {@code s}, in board pixels. */
    private static double distance(Segment s, double x, double y) {
        double t = Math.clamp(projection(s, x, y), 0, 1);
        return Math.hypot(s.x1() + (s.x2() - s.x1()) * t - x, s.y1() + (s.y2() - s.y1()) * t - y);
    }

    private static @NonNull BoardPoint along(BoardPoint from, BoardPoint to, double t) {
        return new BoardPoint(from.x() + (to.x() - from.x()) * t, from.y() + (to.y() - from.y()) * t);
    }
}
