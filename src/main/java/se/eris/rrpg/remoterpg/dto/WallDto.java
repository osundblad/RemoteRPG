package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.UUID;

/**
 * {@code revealed} only matters for secret doors. Players never receive a secret door before it is revealed; they
 * get it disguised as a plain wall instead.
 */
public record WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                      boolean revealed) {

    public static WallDto from(Wall w) {
        return new WallDto(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(), w.isDoorOpen(),
                w.isRevealed());
    }

    /** The same segment as a closed plain wall, giving away nothing about what it really is. */
    public WallDto asPlainWall() {
        return new WallDto(id, x1, y1, x2, y2, WallKind.WALL, false, false);
    }

    /** The part of this wall from {@code from} to {@code to} along it (0 at its first end, 1 at its second). */
    public WallDto between(double from, double to) {
        if (from <= 0 && to >= 1) {
            return this;
        }
        double dx = x2 - x1;
        double dy = y2 - y1;
        return new WallDto(id, x1 + dx * from, y1 + dy * from, x1 + dx * to, y1 + dy * to, kind, doorOpen, revealed);
    }

    /** Whether this can be opened and closed, as opposed to a wall or a still hidden secret door. */
    public boolean isDoor() {
        return kind == WallKind.DOOR || (kind == WallKind.SECRET_DOOR && revealed);
    }
}
