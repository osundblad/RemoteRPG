package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.UUID;

/** {@code revealed} only matters for secret doors, which players never receive before they are revealed. */
public record WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                      boolean revealed) {

    public static WallDto from(Wall w) {
        return new WallDto(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(), w.isDoorOpen(),
                w.isRevealed());
    }

    /** Whether this can be opened and closed, as opposed to a wall or a still hidden secret door. */
    public boolean isDoor() {
        return kind == WallKind.DOOR || (kind == WallKind.SECRET_DOOR && revealed);
    }
}
