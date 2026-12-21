package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.List;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where a token dragged across walls stops, on a map whose walls stop the players' tokens
 * ({@link GameMap#isWallsStopTokens()}). The token's centre goes in a straight line from where it is to where it was
 * let go; at the first wall on the way it stops at the last spot its map's {@link TokenSnap} lets it land on before that
 * wall, or, where tokens go anywhere, its own radius short of it. A move is never refused: at worst the token stays
 * where it is. A token whose centre is on a wall line may leave it either way.
 */
public final class WallStop {

    /** How far along the way (0 to 1) a wall touching the start may be and still let the token go. */
    private static final double START = 1e-9;

    /** How close to a wall's ends a line may pass and still be taken as hitting it (a fraction of the wall). */
    private static final double ENDS = 1e-9;

    /** How far back from the wall, in board pixels, each spot tried for the stop lies from the one before. */
    private static final double STEP_BACK = SQUARE / 10.0;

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
        double hit = firstHit(from, to, walls);
        if (hit < 0) {
            return to;
        }
        double length = Math.hypot(to.x() - from.x(), to.y() - from.y());
        double atWall = hit * length;
        if (snap == TokenSnap.FREE) {
            double back = Math.max(0, atWall - size * SQUARE / 2);
            return along(from, to, back / length);
        }
        for (double d = atWall; d > 0; d -= STEP_BACK) {
            BoardPoint near = along(from, to, d / length);
            BoardPoint spot = snap.snap(shape, near.x(), near.y(), size);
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
        BoardPoint at = from;
        for (BoardPoint next : path) {
            if (firstHit(at, next, walls) >= 0) {
                return stop(shape, snap, size, at, next, walls);
            }
            at = next;
        }
        return at;
    }

    /**
     * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}, touching
     * counted (a wall's end, or a wall through {@code to}) but not a wall through {@code from}; -1 when it meets none. A
     * way along a wall's line meets it nowhere.
     */
    static double firstHit(BoardPoint from, BoardPoint to, List<Segment> walls) {
        double dx = to.x() - from.x();
        double dy = to.y() - from.y();
        if (dx == 0 && dy == 0) {
            return -1;
        }
        double first = -1;
        for (Segment wall : walls) {
            double wx = wall.x2() - wall.x1();
            double wy = wall.y2() - wall.y1();
            double denominator = dx * wy - dy * wx;
            if (denominator == 0) {
                continue;
            }
            double t = ((wall.x1() - from.x()) * wy - (wall.y1() - from.y()) * wx) / denominator;
            double u = ((wall.x1() - from.x()) * dy - (wall.y1() - from.y()) * dx) / denominator;
            if (t > START && t <= 1 + START && u >= -ENDS && u <= 1 + ENDS && (first < 0 || t < first)) {
                first = t;
            }
        }
        return first;
    }

    private static @NonNull BoardPoint along(BoardPoint from, BoardPoint to, double t) {
        return new BoardPoint(from.x() + (to.x() - from.x()) * t, from.y() + (to.y() - from.y()) * t);
    }
}
