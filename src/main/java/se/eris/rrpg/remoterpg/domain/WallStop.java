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
 * where it is. Which side of a wall's line a point lies on is worked out the same way each time, so a token never
 * crosses a wall however close to it it stands; only one whose centre is exactly on a wall's line may leave it
 * either way.
 */
public final class WallStop {

    /** How far back from the wall, in board pixels, each spot tried for the stop lies from the one before. */
    private static final double STEP_BACK = SQUARE / 10.0;

    /**
     * How many spots back from the wall are tried for the stop (six squares' worth) before the token stays where it
     * was: a token of any size finds one well within that, and each try looks at every wall of the map.
     */
    static final int MAX_TRIES = 60;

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
            BoardPoint stop = along(from, to, back / length);
            // Rounding may put a stop very near the wall on its far side: then it stays where it was.
            return firstHit(from, stop, walls) < 0 ? stop : from;
        }
        double d = atWall;
        for (int tries = 0; tries < MAX_TRIES && d > 0; tries++, d -= STEP_BACK) {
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
     * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}; -1 when it
     * meets none. It meets a wall when it goes from one side of the wall's line to the other, or onto it, between the
     * wall's ends, touching counted (a wall's end, or a wall through {@code to}). One that starts exactly on a wall's
     * line, or goes along it, does not meet that wall. The sides are told apart exactly, never within a distance, so a
     * token stopped however near a wall is still on its side.
     */
    static double firstHit(BoardPoint from, BoardPoint to, List<Segment> walls) {
        double dx = to.x() - from.x();
        double dy = to.y() - from.y();
        if (dx == 0 && dy == 0) {
            return -1;
        }
        double first = -1;
        for (Segment wall : walls) {
            double fromSide = side(wall, from);
            if (fromSide == 0) {
                continue; // on the wall's line: it may leave it either way, or go along it
            }
            double toSide = side(wall, to);
            if (toSide != 0 && (toSide > 0) == (fromSide > 0)) {
                continue; // stays on its side of the line
            }
            // The wall's ends on either side of the way, or one on it: the way meets the wall, not only its line.
            double end1 = dx * (wall.y1() - from.y()) - dy * (wall.x1() - from.x());
            double end2 = dx * (wall.y2() - from.y()) - dy * (wall.x2() - from.x());
            if (end1 > 0 && end2 > 0 || end1 < 0 && end2 < 0) {
                continue;
            }
            double t = fromSide / (fromSide - toSide);
            if (first < 0 || t < first) {
                first = t;
            }
        }
        return first;
    }

    /** Which side of the wall's line the point is on, by the sign: 0 on the line. */
    private static double side(Segment wall, BoardPoint point) {
        return (wall.x2() - wall.x1()) * (point.y() - wall.y1()) - (wall.y2() - wall.y1()) * (point.x() - wall.x1());
    }

    private static @NonNull BoardPoint along(BoardPoint from, BoardPoint to, double t) {
        return new BoardPoint(from.x() + (to.x() - from.x()) * t, from.y() + (to.y() - from.y()) * t);
    }
}
