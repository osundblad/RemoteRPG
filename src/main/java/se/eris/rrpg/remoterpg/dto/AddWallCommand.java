package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallKind;

/** {@code color} is optional ({@code #rrggbb}); without it the wall keeps the default look. */
public record AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color) {

    public AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind) {
        this(x1, y1, x2, y2, kind, null);
    }
}
