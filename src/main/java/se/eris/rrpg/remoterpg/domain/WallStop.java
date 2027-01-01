package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.List;
import java.util.function.UnaryOperator;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where a token dragged across walls stops, on a map whose walls stop the players' tokens
 * ({@link GameMap#isWallsStopTokens()}). The token's center goes in a straight line from where it is to where it was
 * let go; at the first wall on the way it stops at the last spot its map's {@link TokenSnap} lets it land on before that
 * wall, or, where tokens go anywhere, its own radius short of it. A move is never refused: at worst the token stays
 * where it is. A way that comes within {@link #TOUCH} of a wall meets it, so a player's token never comes to rest on a
 * wall, nor slips past one at a corner.
 * <p>
 * A token's center may be on a wall already: the GM put it there or drew the wall through it, or the GM closed a door
 * on a token standing in the doorway (with Half placement a token may stand on an open door's line). Such a token may
 * go along the wall's line, and leave it to the side it came from ({@code cameFrom}, see {@link #cameFrom}), but not to
 * the other side: a way there meets the wall where it starts, so the token stays where it is. When it is not known
 * which side it came from (it came from a spot on the wall too, or the server has restarted since), it may leave to
 * neither side until the GM moves it or opens the door. So a door closed on a token in the doorway never lets it
 * through.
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
     * center is this near one is on it (see {@link #firstHit}). Far more than the rounding of the sums, far less than
     * anything seen.
     */
    static final double TOUCH = 0.001;

    /**
     * How far, in board pixels, a wall must be from the box round a way, or wholly to one side of the way's line, to be
     * passed over without the sums that tell whether the way meets it: twice {@link #TOUCH}, so the rounding of those
     * sums (far below it) never passes over a wall that the way meets.
     */
    private static final double APART = 2 * TOUCH;

    private WallStop() {
    }

    /** The lines of the walls that stop tokens, of those given. */
    public static @NonNull List<Segment> stopping(List<Wall> walls) {
        return walls.stream().filter(Wall::blocksTokens).flatMap(w -> w.segments().stream()).toList();
    }

    /**
     * Where a token of {@code size} going from {@code from} to {@code to} (where it lands, already snapped) stops on a
     * grid of {@code shape} under {@code snap}: {@code to} when no wall of {@code walls} is in the way. Where it came
     * from is not known (see {@link #stop(GridShape, TokenSnap, double, BoardPoint, BoardPoint, List, UnaryOperator,
     * BoardPoint)}).
     */
    public static @NonNull BoardPoint stop(GridShape shape, TokenSnap snap, double size, BoardPoint from, BoardPoint to,
                                           List<Segment> walls) {
        return stop(shape, snap, size, from, to, walls, UnaryOperator.identity(), null);
    }

    /**
     * As {@link #stop(GridShape, TokenSnap, double, BoardPoint, BoardPoint, List)}, with each spot tried kept where
     * tokens may be by {@code keep} (the board's edges) before it is checked against the walls, and the token having
     * come to {@code from} from {@code cameFrom} (null when not known): a wall {@code from} is on lets it leave only to
     * that side.
     */
    public static @NonNull BoardPoint stop(GridShape shape, TokenSnap snap, double size, BoardPoint from, BoardPoint to,
                                           List<Segment> walls, UnaryOperator<BoardPoint> keep,
                                           @Nullable BoardPoint cameFrom) {
        double hit = firstHit(from, to, walls, cameFrom);
        if (hit < 0) {
            return to;
        }
        double length = from.distanceTo(to);
        double atWall = hit * length;
        if (snap == TokenSnap.FREE) {
            double back = Math.max(0, atWall - size * SQUARE / 2);
            BoardPoint stop = from.towards(to, back / length);
            // Rounding may put a stop very near the wall on its far side: then it stays where it was.
            return firstHit(from, stop, walls, cameFrom) < 0 ? stop : from;
        }
        double d = atWall;
        for (int tries = 0; tries < MAX_TRIES && d > 0; tries++, d -= STEP_BACK) {
            BoardPoint near = from.towards(to, d / length);
            BoardPoint spot = keep.apply(snap.snap(shape, near.x(), near.y(), size));
            if (firstHit(from, spot, walls, cameFrom) < 0) {
                return spot;
            }
        }
        return from;
    }

    /**
     * Where a token of {@code size} going from {@code from} by each spot of {@code path} in turn (where it lands,
     * already snapped, the waypoints first and where it was let go last) stops: each leg goes straight, as
     * {@link #stop} has it, and the first leg a wall stops ends the way there. The last spot when no wall is in the way;
     * {@code from} when the path is empty. Where it came from is not known (see {@link #stopAlong(GridShape, TokenSnap,
     * double, BoardPoint, List, List, UnaryOperator, BoardPoint)}).
     */
    public static @NonNull BoardPoint stopAlong(GridShape shape, TokenSnap snap, double size, BoardPoint from,
                                                List<BoardPoint> path, List<Segment> walls) {
        return stopAlong(shape, snap, size, from, path, walls, UnaryOperator.identity(), null);
    }

    /**
     * As {@link #stopAlong(GridShape, TokenSnap, double, BoardPoint, List, List)}, each spot tried kept by {@code keep},
     * the token having come to {@code from} from {@code cameFrom} (null when not known). Each later leg came from where
     * the one before it started.
     */
    public static @NonNull BoardPoint stopAlong(GridShape shape, TokenSnap snap, double size, BoardPoint from,
                                                List<BoardPoint> path, List<Segment> walls,
                                                UnaryOperator<BoardPoint> keep, @Nullable BoardPoint cameFrom) {
        return wayAlong(shape, snap, size, from, path, walls, keep, cameFrom).getLast();
    }

    /**
     * The spots the token goes by as {@link #stopAlong} has it: {@code from}, each spot of {@code path} it reaches, and
     * last where it stops. No leg between them meets a wall.
     */
    public static @NonNull List<BoardPoint> wayAlong(GridShape shape, TokenSnap snap, double size, BoardPoint from,
                                                     List<BoardPoint> path, List<Segment> walls,
                                                     UnaryOperator<BoardPoint> keep, @Nullable BoardPoint cameFrom) {
        List<BoardPoint> way = new ArrayList<>();
        way.add(from);
        BoardPoint before = cameFrom;
        BoardPoint at = from;
        for (BoardPoint next : path) {
            if (firstHit(at, next, walls, before) >= 0) {
                way.add(stop(shape, snap, size, at, next, walls, keep, before));
                return way;
            }
            way.add(next);
            before = at;
            at = next;
        }
        return way;
    }

    /**
     * Whether a token that goes by each spot of {@code way} in turn, the first where it starts, having come there from
     * {@code cameFrom} (null when not known), meets none of {@code walls}: told as {@link #stopAlong} tells it.
     */
    public static boolean isClear(List<BoardPoint> way, List<Segment> walls, @Nullable BoardPoint cameFrom) {
        BoardPoint before = cameFrom;
        for (int i = 1; i < way.size(); i++) {
            if (firstHit(way.get(i - 1), way.get(i), walls, before) >= 0) {
                return false;
            }
            before = way.get(i - 1);
        }
        return true;
    }

    /**
     * Where a token that went from {@code from} to {@code to} came from, as {@link #stop} takes it, among
     * {@code walls} (all of its map's, open doors too, as any of them may stop it later): null when {@code to} is on
     * none of them (there is no side to remember); {@code before} (where it came from to {@code from}) when
     * {@code from} was on every wall {@code to} is on (it went along them, or only turned); else {@code from}.
     */
    public static @Nullable BoardPoint cameFrom(@Nullable BoardPoint before, BoardPoint from, BoardPoint to,
                                                List<Segment> walls) {
        boolean onAny = false;
        boolean wentAlong = true;
        for (Segment wall : walls) {
            if (on(wall, to)) {
                onAny = true;
                wentAlong &= on(wall, from);
            }
        }
        if (!onAny) {
            return null;
        }
        return wentAlong ? before : from;
    }

    /** Whether the point is on one of the walls. */
    public static boolean onAny(List<Segment> walls, BoardPoint p) {
        return walls.stream().anyMatch(wall -> on(wall, p));
    }

    /** Whether the point is within {@link #TOUCH} of the wall, the box round the wall tried first. */
    private static boolean on(Segment wall, BoardPoint p) {
        return Math.max(wall.x1(), wall.x2()) >= p.x() - APART && Math.min(wall.x1(), wall.x2()) <= p.x() + APART
                && Math.max(wall.y1(), wall.y2()) >= p.y() - APART && Math.min(wall.y1(), wall.y2()) <= p.y() + APART
                && distance(wall, p.x(), p.y()) <= TOUCH;
    }

    /**
     * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}; -1 when it
     * meets none. It meets a wall when it crosses it (from one side of the wall's line to the other between its ends,
     * told by the signs) or comes within {@link #TOUCH} of it anywhere: at {@code to}, at a wall's end, or going along
     * its line. So a way that ends near a wall, or passes a corner however closely, meets it, whatever the rounding.
     * <p>
     * A wall within {@code TOUCH} of {@code from} (the token is on it) is met where the way starts (0) when the way
     * leaves its line to the side {@code cameFrom} is not on, or to either side when {@code cameFrom} is null or on the
     * line too; going along its line, or off it to the side it came from, does not meet it.
     * <p>
     * A wall {@link #APART} from the box round the way, or wholly that far to one side of the way's line, can meet it in
     * none of these ways, and is passed over before the distances are worked out: most of a map's walls, for most ways.
     */
    static double firstHit(BoardPoint from, BoardPoint to, List<Segment> walls, @Nullable BoardPoint cameFrom) {
        double dx = to.x() - from.x();
        double dy = to.y() - from.y();
        if (dx == 0 && dy == 0) {
            return -1;
        }
        Segment way = new Segment(from.x(), from.y(), to.x(), to.y());
        double left = Math.min(from.x(), to.x()) - APART;
        double right = Math.max(from.x(), to.x()) + APART;
        double top = Math.min(from.y(), to.y()) - APART;
        double bottom = Math.max(from.y(), to.y()) + APART;
        // APART off the way's line in the measure side() gives: the distance times the way's length.
        double aside = APART * Math.hypot(dx, dy);
        double first = -1;
        for (Segment wall : walls) {
            if (Math.max(wall.x1(), wall.x2()) < left || Math.min(wall.x1(), wall.x2()) > right
                    || Math.max(wall.y1(), wall.y2()) < top || Math.min(wall.y1(), wall.y2()) > bottom) {
                continue;
            }
            double end1 = side(way, wall.x1(), wall.y1());
            double end2 = side(way, wall.x2(), wall.y2());
            if (end1 > aside && end2 > aside || end1 < -aside && end2 < -aside) {
                continue;
            }
            double t;
            if (distance(wall, from.x(), from.y()) <= TOUCH) {
                t = leavesAcross(wall, to, cameFrom) ? 0 : -1;
            } else {
                t = meets(way, wall, end1, end2);
            }
            if (t >= 0 && (first < 0 || t < first)) {
                first = t;
            }
        }
        return first;
    }

    /**
     * Whether a way from a spot on {@code wall} to {@code to} leaves the wall's line to a side the token may not leave
     * it to: the side {@code cameFrom} is not on, or either side when {@code cameFrom} is null or on the line too. A
     * spot within {@link #TOUCH} of the line counts as on it.
     */
    private static boolean leavesAcross(Segment wall, BoardPoint to, @Nullable BoardPoint cameFrom) {
        double near = TOUCH * Math.hypot(wall.x2() - wall.x1(), wall.y2() - wall.y1());
        double toSide = side(wall, to.x(), to.y());
        if (Math.abs(toSide) <= near) {
            return false; // along its line
        }
        if (cameFrom == null) {
            return true;
        }
        double cameSide = side(wall, cameFrom.x(), cameFrom.y());
        return Math.abs(cameSide) <= near || (cameSide > 0) != (toSide > 0);
    }

    /**
     * How far along {@code way} (0 to 1) it first meets {@code wall}, its start not on it; -1 when it does not.
     * {@code end1} and {@code end2} are which side of the way's line the wall's ends are on, by the sign.
     */
    private static double meets(Segment way, Segment wall, double end1, double end2) {
        double fromSide = side(wall, way.x1(), way.y1());
        double toSide = side(wall, way.x2(), way.y2());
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
    static double distance(Segment s, double x, double y) {
        double t = Math.clamp(projection(s, x, y), 0, 1);
        return Math.hypot(s.x1() + (s.x2() - s.x1()) * t - x, s.y1() + (s.y2() - s.y1()) * t - y);
    }
}
