package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.UUID;

/**
 * {@code color} is optional ({@code #rrggbb}); without it the wall keeps the default look. {@code id} (optional) is the
 * id the client made for it, so it can remove it again to undo building it. A door, secret door or window cuts the
 * plain walls it lies along; {@code undoId} (optional) is what puts those back with Undo.
 */
public record AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id,
                             UUID undoId) {

    public AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind, String color, UUID id) {
        this(x1, y1, x2, y2, kind, color, id, null);
    }
}
