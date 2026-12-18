package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.Collection;
import java.util.UUID;

/**
 * {@code revealed} only matters for secret doors. Players never receive a secret door before it is revealed; they
 * get it disguised as a plain wall instead. {@code color} is the color the GM drew it in, or null for the default
 * look. {@code thickness} is how thick it is drawn (see {@link WallThickness}) and {@code cap} how its free ends are
 * drawn (see {@link WallCap}); never null.
 */
public record WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                      boolean revealed, String color, WallThickness thickness, WallCap cap) {

    /** How far off a wall may lie and still count as in line with another, in board pixels. */
    private static final double IN_LINE = 1;

    public WallDto {
        thickness = thickness == null ? WallThickness.THIN : thickness;
        cap = cap == null ? WallCap.ROUND : cap;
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
                w.isRevealed(), w.getColor(), w.getThickness(), w.getCap());
    }

    /**
     * The same segment as a closed plain wall, giving away nothing about what it really is. It keeps its color,
     * thickness and ends: the GM draws a secret door like the wall around it to hide it.
     */
    public @NonNull WallDto asPlainWall() {
        return new WallDto(id, x1, y1, x2, y2, WallKind.WALL, false, false, color, thickness, cap);
    }

    /**
     * This secret door as the players see it until they find it: a plain wall that looks like the plain wall it lies in
     * (one of {@code walls} in line with it that touches it or runs over it): its color, thickness and ends, so neither
     * the wall nor the hatching along it tells it from the rest of that wall, whatever it was drawn in. Its own look
     * when it lies in no wall.
     */
    public @NonNull WallDto asPlainWallAmong(Collection<WallDto> walls) {
        WallDto look = walls.stream()
                .filter(w -> w.kind() == WallKind.WALL && !w.id().equals(id) && inLineWith(w))
                .findFirst().orElse(this);
        return new WallDto(id, x1, y1, x2, y2, WallKind.WALL, false, false, look.color, look.thickness, look.cap);
    }

    /** Whether the wall lies on this one's line (within a pixel) and touches or overlaps it along it. */
    private boolean inLineWith(WallDto wall) {
        double length = length();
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

    /** The part of this wall from {@code from} to {@code to} along it (0 at its first end, 1 at its second). */
    public @NonNull WallDto between(double from, double to) {
        if (from <= 0 && to >= 1) {
            return this;
        }
        double dx = x2 - x1;
        double dy = y2 - y1;
        return new WallDto(id, x1 + dx * from, y1 + dy * from, x1 + dx * to, y1 + dy * to, kind, doorOpen, revealed,
                color, thickness, cap);
    }

    /** Whether this can be opened and closed (a door or window), as opposed to a wall or a still hidden secret door. */
    public boolean isOpenable() {
        return kind == WallKind.DOOR || kind == WallKind.WINDOW || (kind == WallKind.SECRET_DOOR && revealed);
    }

    /** Whether it stops the PCs' sight: everything but an open door or window. */
    public boolean blocksVision() {
        return !isOpenable() || !doorOpen;
    }

    /** The wall as a line for the fog's calculation. */
    public @NonNull Segment segment() {
        return new Segment(x1, y1, x2, y2);
    }

    /** How long the wall is, in board pixels. */
    public double length() {
        return Math.hypot(x2 - x1, y2 - y1);
    }
}
