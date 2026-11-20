package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.List;
import java.util.UUID;

/** Several segments of one kind and color at once, such as a circle wall. {@code color} is optional ({@code #rrggbb}). */
public record AddWallsCommand(List<WallSegment> segments, WallKind kind, String color) {

    /** {@code id} (optional) is the id the client made for the wall, so it can remove it again to undo building it. */
    public record WallSegment(double x1, double y1, double x2, double y2, UUID id) {

        public WallSegment(double x1, double y1, double x2, double y2) {
            this(x1, y1, x2, y2, null);
        }
    }
}
