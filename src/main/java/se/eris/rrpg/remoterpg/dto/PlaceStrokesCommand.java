package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** Drawings already made put where each {@link Place} says, together: turned, or put back as they were. */
public record PlaceStrokesCommand(List<Place> strokes) {

    /** Where the drawing {@code id} goes: its points, x0, y0, x1, y1, ... in board pixels. */
    public record Place(UUID id, List<Double> points) {
    }
}
