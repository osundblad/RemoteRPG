package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** Walls already drawn put where each {@link Place} says, together: turned, or put back as they were. */
public record PlaceWallsCommand(List<Place> walls) {

    /**
     * Where the wall {@code id} goes: its two ends, in board pixels, and, for a wall that bends, each of the points
     * between them ({@code bends}: x, y, x, y, ...), as many as it has.
     */
    public record Place(UUID id, double x1, double y1, double x2, double y2, List<Double> bends) {

        /** A straight wall. */
        public Place(UUID id, double x1, double y1, double x2, double y2) {
            this(id, x1, y1, x2, y2, null);
        }
    }
}
