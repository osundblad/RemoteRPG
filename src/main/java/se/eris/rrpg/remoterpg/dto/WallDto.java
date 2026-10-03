package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.UUID;

public record WallDto(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen) {

    public static WallDto from(Wall w) {
        return new WallDto(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(), w.isDoorOpen());
    }
}
