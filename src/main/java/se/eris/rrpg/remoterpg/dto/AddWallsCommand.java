package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;

import java.util.List;
import java.util.UUID;

/**
 * Several segments of one kind, color and thickness at once, such as a circle wall. {@code color} is optional
 * ({@code #rrggbb}); so is {@code thickness}, thin without it.
 */
public record AddWallsCommand(List<WallSegment> segments, WallKind kind, String color, WallThickness thickness) {

    public AddWallsCommand(List<WallSegment> segments, WallKind kind, String color) {
        this(segments, kind, color, null);
    }

    /** {@code id} (optional) is the id the client made for the wall, so it can remove it again to undo building it. */
    public record WallSegment(double x1, double y1, double x2, double y2, UUID id) {
    }
}
