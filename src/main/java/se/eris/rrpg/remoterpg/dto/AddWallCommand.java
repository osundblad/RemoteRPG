package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;

import java.util.List;
import java.util.UUID;

/**
 * {@code color} is optional ({@code #rrggbb}); without it the wall keeps the default look. {@code id} (optional) is the
 * id the client made for it, so it can remove it again to undo building it. A door, secret door or window cuts the
 * plain walls it lies along; {@code undoId} (optional) is what puts those back with Undo. {@code thickness} (optional)
 * is how thick a plain wall is drawn; without it, thin. {@code cap} (optional) is how its free ends are drawn; without
 * it, round. {@code bends} (optional) are the points between its ends, x, y, x, y, ..., of a plain wall that bends.
 */
public record AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id,
                             UUID undoId, WallThickness thickness, WallCap cap, List<Double> bends) {

    public AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id,
                          UUID undoId, WallThickness thickness, WallCap cap) {
        this(x1, y1, x2, y2, kind, color, id, undoId, thickness, cap, null);
    }

    public AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id,
                          UUID undoId, WallThickness thickness) {
        this(x1, y1, x2, y2, kind, color, id, undoId, thickness, null);
    }

    public AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id,
                          UUID undoId) {
        this(x1, y1, x2, y2, kind, color, id, undoId, null, null);
    }

    public AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id) {
        this(x1, y1, x2, y2, kind, color, id, null, null, null);
    }
}
