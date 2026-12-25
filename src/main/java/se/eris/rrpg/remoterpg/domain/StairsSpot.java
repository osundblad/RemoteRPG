package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;
import java.util.function.UnaryOperator;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/** Whether a token stands on stairs, and where one that takes them arrives at the other end. */
public final class StairsSpot {

    /** How far from the middle of the stairs a token may arrive, in half squares: three squares. */
    private static final int REACH = 6;
    /** How far apart the spots tried for a way lie, in board pixels: a quarter of a square. */
    private static final double STEP = SQUARE / 4.0;
    /** How far a way off the stairs is looked for, in steps of {@link #STEP}: three squares. */
    private static final int STEPS = 12;
    /** How many spots are looked at for a way off the stairs. */
    private static final int MAX_LOOKS = 24;
    /**
     * How many steps a search for ways may take, as each is checked against every wall near: more than the longest way
     * off the stairs takes, but far fewer than {@link #MAX_LOOKS} of them.
     */
    private static final int MAX_STEPS = 500;
    /**
     * How many times those steps together may look at a wall, about: among very many walls a search gets fewer steps,
     * and a way not found by then is taken for none.
     */
    private static final int MAX_WALLS_LOOKED_AT = 100_000;
    /** How far in from the edge of the stairs a token has to come to be on them, as a part of their width or height. */
    private static final double INSIDE = 0.05;
    /**
     * How near a wall runs to where stairs are walked to run over it, in board pixels, besides what the rounding of
     * that spot moves it ({@link #ROUNDED}).
     */
    private static final double OVER = 0.05;
    /** How far a spot kept with a tag may be from where it was put, as a part of the stairs' size. */
    private static final double ROUNDED = 0.00005;
    /** Tokens side by side touch without standing on each other; this much, in board pixels, is let pass. */
    private static final double SLACK = 1;

    private StairsSpot() {
    }

    /** A token on the map: its center and its size (see {@link TokenSize}). */
    public record Standing(double x, double y, double size) {
    }

    /**
     * The walls round stairs.
     *
     * @param stopping what stops tokens now: walls, closed doors, and windows
     * @param own      the walls that belong to the stairs themselves: only these tell that a spot of the stairs is shut
     *                 in, as in the pillar of a spiral. The walls of the room they are in never do, however small it is
     */
    public record Walls(List<Segment> stopping, List<Segment> own) {

        /** Those of a map, round these stairs of it. */
        public static @NonNull Walls of(List<Wall> walls, MapObject stairs) {
            return new Walls(WallStop.stopping(walls), WallStop.stopping(walls.stream()
                    .filter(wall -> wall.getKind() == WallKind.WALL && stairs.getId().equals(wall.getObjectId()))
                    .toList()));
        }

        private @NonNull Walls near(BoardPoint at) {
            return new Walls(StairsSpot.near(stopping, at), StairsSpot.near(own, at));
        }
    }

    /**
     * Whether a token of {@code size} with its center at {@code at} stands on the object: its center is on it, or it
     * covers the object's (a large token on small stairs has its center on a corner beside them).
     */
    public static boolean standsOn(MapObject stairs, BoardPoint at, double size) {
        double half = TokenSize.across(size) * SQUARE / 2.0;
        return covers(stairs, at)
                || Math.abs(at.x() - stairs.getX()) < half && Math.abs(at.y() - stairs.getY()) < half;
    }

    /**
     * Whether something that stops tokens (a wall, a closed door, a window, or a secret door not found yet) runs over
     * where the stairs are open (see {@link #open}), its line through that very spot rather than beside it: then the
     * players' tokens neither get to them nor arrive by them. The stairs' own walls over their middle do not shut them,
     * as they are open beside those.
     */
    public static boolean isShut(MapObject stairs, StairsWay way, Walls round) {
        BoardPoint walked = walked(stairs, way);
        return isShut(stairs, way, open(stairs, way, walked, round.near(walked)), round);
    }

    private static boolean isShut(MapObject stairs, StairsWay way, BoardPoint open, Walls round) {
        double over = !keepsItsSpot(stairs, way) ? OVER
                : OVER + Math.hypot(stairs.getWidth(), stairs.getHeight()) * SQUARE * ROUNDED;
        return round.stopping().stream().anyMatch(wall -> WallStop.distance(wall, open.x(), open.y()) <= over);
    }

    /**
     * Whether no wall parts a token at {@code at} from the stairs it stands on (see {@link #standsOn}): it can go to
     * where they are open (see {@link #open}), straight or over the stairs, from beside them straight onto them first.
     * Stairs may reach past a wall, a large token covers what is behind one, and a door may be closed on a token.
     *
     * @param way      the way it takes them
     * @param cameFrom where a token on a wall came from, as {@link WallStop#isClear} takes it
     */
    public static boolean isWithinReach(MapObject stairs, StairsWay way, BoardPoint at, Walls round,
                                        @Nullable BoardPoint cameFrom) {
        BoardPoint walked = walked(stairs, way);
        BoardPoint open = open(stairs, way, walked, round.near(walked));
        if (isShut(stairs, way, open, round)) {
            return false;
        }
        List<Segment> walls = roundStairsAnd(at, stairs, round.stopping());
        if (WallStop.isClear(List.of(at, open), walls, cameFrom)) {
            return true;
        }
        BoardPoint start = at;
        BoardPoint before = cameFrom;
        if (!covers(stairs, at)) {
            start = nearestOn(stairs, at);
            before = at;
            if (!WallStop.isClear(List.of(at, start), walls, cameFrom)) {
                return false;
            }
        }
        BoardPoint from = start;
        BoardPoint cameToStart = before;
        return leads(from, cameToStart, walls, stepsAmong(walls), spot -> covers(stairs, spot),
                spot -> WallStop.isClear(List.of(spot, open), walls, spot.equals(from) ? cameToStart : null));
    }

    /** The spot of the stairs nearest to one beside them, a little in from their edge. */
    private static @NonNull BoardPoint nearestOn(MapObject stairs, BoardPoint beside) {
        ObjectFrame frame = ObjectFrame.of(stairs);
        double[] on = frame.toObject(beside.x(), beside.y());
        double inside = 0.5 - INSIDE;
        double out = Math.hypot(on[0], on[1]);
        double[] nearest = stairs.isRound() ? new double[]{on[0] * inside / out, on[1] * inside / out}
                : new double[]{Math.clamp(on[0], -inside, inside), Math.clamp(on[1], -inside, inside)};
        double[] spot = frame.toBoard(nearest[0], nearest[1]);
        return new BoardPoint(spot[0], spot[1]);
    }

    /** Whether the point is on the object, its edge included. */
    private static boolean covers(MapObject object, BoardPoint at) {
        double[] on = ObjectFrame.of(object).toObject(at.x(), at.y());
        return object.isRound() ? Math.hypot(on[0], on[1]) <= 0.5 + 1e-9
                : Math.abs(on[0]) <= 0.5 + 1e-9 && Math.abs(on[1]) <= 0.5 + 1e-9;
    }

    /**
     * Where a token of {@code size} arrives on the stairs: the spot nearest where the way is walked where it may be put
     * down ({@code snap} on a grid of {@code shape}, then {@code keep}) with no wall between it and where the stairs
     * are open (see {@link #open}), or, when one of {@code others} stands there, the nearest one free, on the stairs
     * or beside them. With none free within three squares it shares the first, and where the walls leave no such spot
     * it is put where the stairs are open, whatever the grid.
     *
     * @param way    the way of the stairs it arrives by
     * @param others the tokens that make a spot taken: only those the players may know of, or a token put beside an
     *               empty spot would tell them that something is there
     */
    public static @NonNull BoardPoint arrival(MapObject stairs, StairsWay way, GridShape shape, TokenSnap snap,
                                              double size, Walls walls, List<Standing> others,
                                              UnaryOperator<BoardPoint> keep) {
        BoardPoint walked = walked(stairs, way);
        BoardPoint open = open(stairs, way, walked, walls.near(walked));
        List<Segment> near = near(walls.stopping(), walked);
        List<BoardPoint> spots = spots(walked, shape, snap, size, keep).stream()
                .filter(spot -> spot.equals(open)
                        || !WallStop.onAny(near, spot) && WallStop.isClear(List.of(open, spot), near, null)).toList();
        if (spots.isEmpty()) {
            return keep.apply(open);
        }
        BoardPoint first = spots.stream().filter(spot -> covers(stairs, spot)).findFirst().orElse(spots.getFirst());
        return spots.stream()
                .sorted(Comparator.comparingDouble(first::distanceTo))
                .filter(spot -> isFree(spot, size, others))
                .findFirst().orElse(first);
    }

    /**
     * Where the stairs are open: where the way is walked, also with a wall or a closed door over that spot, which shuts
     * them (players' tokens do not arrive there then). When only the middle of the object is known, and the stairs' own
     * walls shut it in as the pillar of a spiral does, it is the nearest spot of the stairs that a token can leave, if
     * there is one with no other wall between. It is the same for every token, whatever its size and the grid, so that
     * it tells which side of the walls near them the stairs are on.
     */
    private static @NonNull BoardPoint open(MapObject stairs, StairsWay way, BoardPoint walked, Walls near) {
        List<Segment> own = near.own();
        if (own.isEmpty() || keepsItsSpot(stairs, way)) {
            return walked;
        }
        Set<Segment> theirs = new HashSet<>(own);
        List<Segment> others = near.stopping().stream().filter(wall -> !theirs.contains(wall)).toList();
        int[] stepsLeft = stepsAmong(own);
        double far = STEPS * STEP;
        List<BoardPoint> shutIn = new ArrayList<>();
        List<BoardPoint> spots = spots(walked, GridShape.SQUARES, TokenSnap.FREE, 1, UnaryOperator.identity());
        for (BoardPoint spot : spots.stream().filter(spot -> spot.equals(walked) || isWellWithin(stairs, spot))
                .limit(MAX_LOOKS).toList()) {
            // On a wall of theirs it could not leave; in plain sight of a spot with no way off, it has none either
            if (WallStop.onAny(own, spot) || !WallStop.isClear(List.of(walked, spot), others, null)
                    || shutIn.stream().anyMatch(other -> WallStop.isClear(List.of(other, spot), own, null))) {
                continue;
            }
            if (leads(spot, null, own, stepsLeft, _ -> true,
                    to -> Math.abs(to.x() - spot.x()) >= far || Math.abs(to.y() - spot.y()) >= far
                            || !covers(stairs, to))) {
                return spot;
            }
            shutIn.add(spot);
        }
        return walked;
    }

    /** Whether the point is a step in from the edge of the circle, or ellipse, that fills the object, as a spiral does. */
    private static boolean isWellWithin(MapObject object, BoardPoint at) {
        double[] on = ObjectFrame.of(object).toObject(at.x(), at.y());
        double halfWidth = object.getWidth() * SQUARE / 2 - STEP;
        double halfHeight = object.getHeight() * SQUARE / 2 - STEP;
        return halfWidth > 0 && halfHeight > 0 && Math.hypot(on[0] * object.getWidth() * SQUARE / halfWidth,
                on[1] * object.getHeight() * SQUARE / halfHeight) <= 1 + 1e-9;
    }

    /** How many steps a search among these walls may take, to count down. */
    private static int @NonNull [] stepsAmong(List<Segment> walls) {
        return new int[]{Math.min(MAX_STEPS, MAX_WALLS_LOOKED_AT / Math.max(1, walls.size()))};
    }

    /** The walls any part of which may lie on the stairs or between them and a point. */
    private static @NonNull List<Segment> roundStairsAnd(BoardPoint at, MapObject stairs, List<Segment> walls) {
        double half = Math.hypot(stairs.getWidth(), stairs.getHeight()) * SQUARE / 2 + SQUARE;
        return within(walls, Math.min(stairs.getX() - half, at.x() - SQUARE),
                Math.min(stairs.getY() - half, at.y() - SQUARE), Math.max(stairs.getX() + half, at.x() + SQUARE),
                Math.max(stairs.getY() + half, at.y() + SQUARE));
    }

    /** Whether it is known where on the object the way is walked: the spot is kept with its tag. */
    private static boolean keepsItsSpot(MapObject stairs, StairsWay way) {
        Stairs.Way taken = stairs.getStairs().way(way);
        return taken != null && taken.x() != null && taken.y() != null;
    }

    /**
     * Where on the board a way of the stairs is walked: the spot kept with its tag (on the edge of a round object when
     * that lies beside it), or the middle of the object.
     */
    private static @NonNull BoardPoint walked(MapObject stairs, StairsWay way) {
        if (!keepsItsSpot(stairs, way)) {
            return new BoardPoint(stairs.getX(), stairs.getY());
        }
        Stairs.Way taken = stairs.getStairs().way(way);
        double out = Math.hypot(taken.x(), taken.y());
        double part = stairs.isRound() && out > 0.5 ? 0.5 / out : 1;
        double[] at = ObjectFrame.of(stairs).toBoard(taken.x() * part, taken.y() * part);
        return new BoardPoint(at[0], at[1]);
    }

    /** The spots where the token may be put down within reach of the middle, the nearest first. */
    private static @NonNull List<BoardPoint> spots(BoardPoint middle, GridShape shape, TokenSnap snap, double size,
                                                   UnaryOperator<BoardPoint> keep) {
        Set<BoardPoint> spots = new LinkedHashSet<>();
        for (int i = -REACH; i <= REACH; i++) {
            for (int j = -REACH; j <= REACH; j++) {
                spots.add(keep.apply(snap.snap(shape, middle.x() + i * SQUARE / 2.0, middle.y() + j * SQUARE / 2.0,
                        size)));
            }
        }
        List<BoardPoint> nearestFirst = new ArrayList<>(spots);
        nearestFirst.sort(Comparator.comparingDouble(middle::distanceTo));
        return nearestFirst;
    }

    /** The walls any part of which may lie within reach of the middle, or a step beyond: a map may have thousands. */
    private static @NonNull List<Segment> near(List<Segment> walls, BoardPoint middle) {
        double reach = REACH * SQUARE / 2.0 + STEPS * STEP + SQUARE;
        return within(walls, middle.x() - reach, middle.y() - reach, middle.x() + reach, middle.y() + reach);
    }

    /** The walls whose own box meets this one. */
    private static @NonNull List<Segment> within(List<Segment> walls, double left, double top, double right,
                                                 double bottom) {
        return walls.stream()
                .filter(w -> Math.max(w.x1(), w.x2()) >= left && Math.min(w.x1(), w.x2()) <= right
                        && Math.max(w.y1(), w.y2()) >= top && Math.min(w.y1(), w.y2()) <= bottom)
                .toList();
    }

    /**
     * Whether a token can go from {@code start}, where it came to from {@code cameFrom}, past no wall and by spots that
     * are {@code within} to one that is {@code there}. Each step counts {@code stepsLeft} down; a way not found when
     * none are left is taken for none.
     */
    private static boolean leads(BoardPoint start, @Nullable BoardPoint cameFrom, List<Segment> walls, int[] stepsLeft,
                                 Predicate<BoardPoint> within, Predicate<BoardPoint> there) {
        record Step(int i, int j) {

            BoardPoint from(BoardPoint start) {
                return i == 0 && j == 0 ? start : new BoardPoint(start.x() + i * STEP, start.y() + j * STEP);
            }
        }
        Set<Step> seen = new HashSet<>();
        Deque<Step> next = new ArrayDeque<>();
        Step first = new Step(0, 0);
        seen.add(first);
        next.add(first);
        while (!next.isEmpty() && stepsLeft[0]-- > 0) {
            Step at = next.poll();
            BoardPoint from = at.from(start);
            if (there.test(from)) {
                return true;
            }
            for (Step to : List.of(new Step(at.i() + 1, at.j()), new Step(at.i() - 1, at.j()),
                    new Step(at.i(), at.j() + 1), new Step(at.i(), at.j() - 1))) {
                BoardPoint spot = to.from(start);
                if (!seen.contains(to) && within.test(spot)
                        && WallStop.isClear(List.of(from, spot), walls, at.equals(first) ? cameFrom : null)) {
                    seen.add(to);
                    next.add(to);
                }
            }
        }
        return false;
    }

    /** Whether a token of {@code size} at the spot stands on none of the others. */
    private static boolean isFree(BoardPoint spot, double size, List<Standing> others) {
        return others.stream().noneMatch(other -> {
            double apart = (TokenSize.across(size) + TokenSize.across(other.size())) * SQUARE / 2.0 - SLACK;
            return Math.abs(spot.x() - other.x()) < apart && Math.abs(spot.y() - other.y()) < apart;
        });
    }
}
