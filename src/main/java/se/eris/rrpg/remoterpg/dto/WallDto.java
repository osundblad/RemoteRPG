package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.fog.Polyline;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * {@code revealed} only matters for secret doors. Players never receive a secret door before it is revealed; they
 * get it disguised as a plain wall instead. {@code color} is the color the GM drew it in, or null for the default
 * look. {@code thickness} is how thick it is drawn (see {@link WallThickness}) and {@code cap} how its free ends are
 * drawn (see {@link WallCap}); never null. {@code bends} are the points between its ends, x, y, x, y, ..., null for a
 * straight wall. {@code gaps} says where a wall as the players know it is not known: the numbers of the lines between
 * two points next to each other (0 from the first end to the first bend) that are no wall, but only lead from one
 * stretch they have seen to the next; null for none.
 */
public record WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                      boolean revealed, String color, WallThickness thickness, WallCap cap,
                      @JsonInclude(JsonInclude.Include.NON_NULL) @Nullable List<Double> bends,
                      @JsonInclude(JsonInclude.Include.NON_NULL) @Nullable List<Integer> gaps) {

    /** A stretch of one of a wall's lines, the one numbered {@code line}, from {@code from} to {@code to} along it. */
    public record Stretch(int line, double from, double to) {
    }

    /** How far off a wall may lie and still count as in line with another, in board pixels. */
    private static final double IN_LINE = 1;

    public WallDto {
        thickness = thickness == null ? WallThickness.THIN : thickness;
        cap = cap == null ? WallCap.ROUND : cap;
        bends = bends == null || bends.isEmpty() ? null : List.copyOf(bends);
        gaps = gaps == null || gaps.isEmpty() ? null : List.copyOf(gaps);
    }

    /** A straight wall. */
    public WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                   boolean revealed, String color, WallThickness thickness, WallCap cap) {
        this(id, x1, y1, x2, y2, kind, doorOpen, revealed, color, thickness, cap, null, null);
    }

    /** A wall with round ends, as every wall had before walls had ends of their own. */
    public WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                   boolean revealed, String color, WallThickness thickness) {
        this(id, x1, y1, x2, y2, kind, doorOpen, revealed, color, thickness, WallCap.ROUND);
    }

    /** A thin wall with round ends, as every wall was before walls had a thickness. */
    public WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                   boolean revealed, String color) {
        this(id, x1, y1, x2, y2, kind, doorOpen, revealed, color, WallThickness.THIN, WallCap.ROUND);
    }

    public static @NonNull WallDto from(Wall w) {
        return new WallDto(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(), w.isDoorOpen(),
                w.isRevealed(), w.getColor(), w.getThickness(), w.getCap(), Points.boxed(Points.parse(w.getBends())),
                null);
    }

    /**
     * The same segment as a closed plain wall, giving away nothing about what it really is. It keeps its color,
     * thickness and ends: the GM draws a secret door like the wall around it to hide it.
     */
    public @NonNull WallDto asPlainWall() {
        return new WallDto(id, x1, y1, x2, y2, WallKind.WALL, false, false, color, thickness, cap, bends, gaps);
    }

    /**
     * This secret door as the players see it until they find it: a plain wall that looks like the plain wall it lies in
     * (one of {@code walls} in line with it that touches it or runs over it): its color, thickness and ends, so neither
     * the wall nor the hatching along it tells it from the rest of that wall, whatever it was drawn in. In line with
     * none, as in a wall that curves, it looks like the wall it took the place of ({@link #lookInCurve}); its own look
     * when it lies in no wall.
     */
    public @NonNull WallDto asPlainWallAmong(Collection<WallDto> walls) {
        WallDto look = walls.stream()
                .filter(w -> w.kind() == WallKind.WALL && !w.id().equals(id)
                        && w.segments().stream().anyMatch(this::inLineWith))
                .findFirst().orElseGet(() -> lookInCurve(walls));
        return new WallDto(id, x1, y1, x2, y2, WallKind.WALL, false, false, look.color, look.thickness, look.cap, bends, gaps);
    }

    /**
     * The wall whose look this one has when it is in line with none: itself when a wall that ends where it does looks
     * the same (a secret door gets the look of the curve it is put in, see {@code WallCommands}), or when none ends
     * there. Else the curve was given another look since, and it is the wall that goes on the straightest from it: the
     * walls of a passage behind it end there too, and must not show.
     */
    private WallDto lookInCurve(Collection<WallDto> walls) {
        WallDto straightest = this;
        double least = Double.POSITIVE_INFINITY;
        for (WallDto wall : walls) {
            double turn = wall.kind() == WallKind.WALL && !wall.id().equals(id) ? turnTo(wall) : Double.POSITIVE_INFINITY;
            if (turn == Double.POSITIVE_INFINITY) {
                continue;
            }
            if (Objects.equals(wall.color, color) && wall.thickness == thickness && wall.cap == cap) {
                return this;
            }
            if (turn < least) {
                least = turn;
                straightest = wall;
            }
        }
        return straightest;
    }

    /**
     * How sharply the line turns where the wall goes on from one of its ends (within a pixel): -1 for straight on, 1 for
     * right back; infinite when the wall ends at neither.
     */
    private double turnTo(WallDto wall) {
        List<Segment> lines = wall.segments();
        Segment first = lines.getFirst();
        Segment last = lines.getLast();
        double least = Double.POSITIVE_INFINITY;
        for (Segment door : List.of(new Segment(x1, y1, x2, y2), new Segment(x2, y2, x1, y1))) {
            for (Segment away : List.of(first, new Segment(last.x2(), last.y2(), last.x1(), last.y1()))) {
                double lengths = door.length() * away.length();
                if (lengths > 0 && Math.hypot(door.x1() - away.x1(), door.y1() - away.y1()) <= IN_LINE) {
                    least = Math.min(least, ((door.x2() - door.x1()) * (away.x2() - away.x1())
                            + (door.y2() - door.y1()) * (away.y2() - away.y1())) / lengths);
                }
            }
        }
        return least;
    }

    /** Whether the line lies on this straight wall's (within a pixel) and touches or overlaps it along it. */
    private boolean inLineWith(Segment wall) {
        double length = Math.hypot(x2 - x1, y2 - y1);
        if (length == 0) {
            return false;
        }
        double ux = (x2 - x1) / length;
        double uy = (y2 - y1) / length;
        double off1 = Math.abs((wall.x1() - x1) * uy - (wall.y1() - y1) * ux);
        double off2 = Math.abs((wall.x2() - x1) * uy - (wall.y2() - y1) * ux);
        if (off1 > IN_LINE || off2 > IN_LINE) {
            return false;
        }
        double along1 = (wall.x1() - x1) * ux + (wall.y1() - y1) * uy;
        double along2 = (wall.x2() - x1) * ux + (wall.y2() - y1) * uy;
        return Math.max(along1, along2) >= -IN_LINE && Math.min(along1, along2) <= length + IN_LINE;
    }

    /**
     * This wall as somebody knows it who has seen only these {@code stretches}, in the order they come along it: those
     * that meet at a bend run on round it, and between the others is a gap (see {@link #gaps}), so nothing tells how the
     * wall runs where it was not seen.
     */
    public @NonNull WallDto seen(List<Stretch> stretches) {
        List<Segment> lines = segments();
        List<Double> points = new ArrayList<>();
        List<Integer> unknown = new ArrayList<>();
        Stretch before = null;
        for (Stretch stretch : stretches) {
            Segment line = lines.get(stretch.line());
            Segment part = stretch.from() <= 0 && stretch.to() >= 1 ? line : line.between(stretch.from(), stretch.to());
            boolean goesOn = before != null && before.line() + 1 == stretch.line() && before.to() >= 1
                    && stretch.from() <= 0;
            if (!goesOn) {
                if (before != null) {
                    unknown.add(points.size() / 2 - 1);
                }
                points.add(part.x1());
                points.add(part.y1());
            }
            points.add(part.x2());
            points.add(part.y2());
            before = stretch;
        }
        int last = points.size() - 2;
        return new WallDto(id, points.get(0), points.get(1), points.get(last), points.get(last + 1), kind, doorOpen,
                revealed, color, thickness, cap, points.subList(2, last), unknown);
    }

    /** Whether this can be opened and closed (a door or window), as opposed to a wall or a still hidden secret door. */
    public boolean isOpenable() {
        return kind != null && kind.opens(revealed);
    }

    /** Whether it stops the PCs' sight: everything but an open door or window. */
    public boolean blocksVision() {
        return kind == null || kind.blocksVision(revealed, doorOpen);
    }

    /** The straight lines the wall is made of, without the {@link #gaps}, for the fog's calculation. */
    public @NonNull List<Segment> segments() {
        if (bends == null) {
            return List.of(new Segment(x1, y1, x2, y2));
        }
        List<Segment> lines = Polyline.of(x1, y1, bends.stream().mapToDouble(Double::doubleValue).toArray(), x2, y2)
                .lines();
        List<Integer> unknown = gaps;
        if (unknown == null) {
            return lines;
        }
        List<Segment> known = new ArrayList<>();
        for (int i = 0; i < lines.size(); i++) {
            if (!unknown.contains(i)) {
                known.add(lines.get(i));
            }
        }
        return known;
    }

    /** How many straight lines the walls are made of in all: what working out the view past them goes by. */
    public static int lineCount(Collection<WallDto> walls) {
        return walls.stream().mapToInt(wall -> wall.bends == null ? 1 : 1 + wall.bends.size() / 2).sum();
    }

    /** How long the wall is, in board pixels, along its bends. */
    public double length() {
        return segments().stream().mapToDouble(Segment::length).sum();
    }
}
