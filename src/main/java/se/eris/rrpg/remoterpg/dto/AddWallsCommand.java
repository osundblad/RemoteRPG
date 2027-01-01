package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;

import java.util.List;
import java.util.UUID;

/**
 * Several segments of one kind, color, thickness and ends at once, such as a circle wall. {@code color} is optional
 * ({@code #rrggbb}); so are {@code thickness}, thin without it, and {@code cap}, round without it.
 */
public record AddWallsCommand(List<WallSegment> segments, WallKind kind, String color, WallThickness thickness,
                              WallCap cap) {

    public AddWallsCommand(List<WallSegment> segments, WallKind kind, String color, WallThickness thickness) {
        this(segments, kind, color, thickness, null);
    }

    public AddWallsCommand(List<WallSegment> segments, WallKind kind, String color) {
        this(segments, kind, color, null, null);
    }

    /**
     * {@code id} (optional) is the id the client made for the wall, so it can remove it again to undo building it.
     * {@code bends} (optional) are the points between its ends, x, y, x, y, ..., of a plain wall that bends.
     */
    public record WallSegment(double x1, double y1, double x2, double y2, UUID id, List<Double> bends) {

        /** A straight wall. */
        public WallSegment(double x1, double y1, double x2, double y2, UUID id) {
            this(x1, y1, x2, y2, id, null);
        }
    }
}
