package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** Walls already drawn put where each {@link Place} says, together: turned, or put back as they were. */
public record PlaceWallsCommand(List<Place> walls) {

    /** Where the wall {@code id} goes: its two ends, in board pixels. */
    public record Place(UUID id, double x1, double y1, double x2, double y2) {
    }
}
