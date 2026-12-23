package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.UnaryOperator;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/** Whether a token stands on stairs, and where one that takes them arrives at the other end. */
public final class StairsSpot {

    /** How far from the middle of the stairs a token may arrive, in half squares: three squares. */
    private static final int REACH = 6;
    /** How far apart the spots tried for a way off the stairs lie, in board pixels: a quarter of a square. */
    private static final double STEP = SQUARE / 4.0;
    /** How far a way off the stairs is looked for, in steps of {@link #STEP}: three squares. */
    private static final int STEPS = 12;
    /** How many spots are looked at for a way off the stairs: each look walks round among all the walls near. */
    private static final int MAX_LOOKS = 24;
    /** Tokens side by side touch without standing on each other; this much, in board pixels, is let pass. */
    private static final double SLACK = 1;

    private StairsSpot() {
    }

    /** A token on the map: its center and its size (see {@link TokenSize}). */
    public record Standing(double x, double y, double size) {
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

    /** Whether the point is on the object, its edge included. */
    private static boolean covers(MapObject object, BoardPoint at) {
        double[] on = ObjectFrame.of(object).toObject(at.x(), at.y());
        return object.isRound() ? Math.hypot(on[0], on[1]) <= 0.5 + 1e-9
                : Math.abs(on[0]) <= 0.5 + 1e-9 && Math.abs(on[1]) <= 0.5 + 1e-9;
    }

    /**
     * Where a token of {@code size} arrives on the stairs: the spot nearest their middle where it may be put down
     * ({@code snap} on a grid of {@code shape}, then {@code keep}) that it can leave (not inside the pillar of a
     * spiral), or, when one of {@code others} stands there, the nearest one free, on the stairs or beside them, with no
     * wall between. With none free within three squares it shares the first.
     *
     * @param walls  what stops tokens on the map ({@link WallStop#stopping})
     * @param others the tokens that make a spot taken: only those the players may know of, or a token put beside an
     *               empty spot would tell them that something is there
     */
    public static @NonNull BoardPoint arrival(MapObject stairs, GridShape shape, TokenSnap snap, double size,
                                              List<Segment> walls, List<Standing> others,
                                              UnaryOperator<BoardPoint> keep) {
        BoardPoint middle = new BoardPoint(stairs.getX(), stairs.getY());
        List<Segment> near = near(walls, middle);
        List<BoardPoint> spots = spots(middle, shape, snap, size, keep);
        BoardPoint first = spots.stream()
                .filter(spot -> covers(stairs, spot))
                .limit(MAX_LOOKS)
                .filter(spot -> mayLeave(stairs, spot, near))
                .findFirst().orElse(spots.getFirst());
        return spots.stream()
                .sorted(Comparator.comparingDouble(first::distanceTo))
                .filter(spot -> isFree(spot, size, others))
                .filter(spot -> spot.equals(first) || WallStop.isClear(List.of(first, spot), near, null))
                .findFirst().orElse(first);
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
        return walls.stream()
                .filter(w -> Math.max(w.x1(), w.x2()) >= middle.x() - reach
                        && Math.min(w.x1(), w.x2()) <= middle.x() + reach
                        && Math.max(w.y1(), w.y2()) >= middle.y() - reach
                        && Math.min(w.y1(), w.y2()) <= middle.y() + reach)
                .toList();
    }

    /**
     * Whether a token can go from the spot to somewhere off the stairs, or three squares away on large ones, past no
     * wall. A spot on a wall is not one to arrive at either.
     */
    private static boolean mayLeave(MapObject stairs, BoardPoint spot, List<Segment> walls) {
        if (walls.isEmpty()) {
            return true;
        }
        if (WallStop.onAny(walls, spot)) {
            return false;
        }
        record Step(int i, int j) {
        }
        Set<Step> seen = new HashSet<>();
        Deque<Step> next = new ArrayDeque<>();
        Step start = new Step(0, 0);
        seen.add(start);
        next.add(start);
        while (!next.isEmpty()) {
            Step at = next.poll();
            BoardPoint from = new BoardPoint(spot.x() + at.i() * STEP, spot.y() + at.j() * STEP);
            if (Math.abs(at.i()) >= STEPS || Math.abs(at.j()) >= STEPS || !covers(stairs, from)) {
                return true;
            }
            for (Step to : List.of(new Step(at.i() + 1, at.j()), new Step(at.i() - 1, at.j()),
                    new Step(at.i(), at.j() + 1), new Step(at.i(), at.j() - 1))) {
                if (!seen.contains(to) && WallStop.isClear(List.of(from,
                        new BoardPoint(spot.x() + to.i() * STEP, spot.y() + to.j() * STEP)), walls, null)) {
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
