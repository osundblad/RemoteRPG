package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM only: erase stretches of plain walls, those a sweep of the eraser went over.
 * {@code undoId} (optional) is as in {@link EraseWallPieceCommand}.
 */
public record EraseWallPartsCommand(List<Part> parts, UUID undoId) {

    public EraseWallPartsCommand(List<Part> parts) {
        this(parts, null);
    }

    /** What goes of one wall. */
    public record Part(UUID wallId, List<Span> spans) {
    }

    /** A stretch of a wall, as fractions along it: 0 at its start and 1 at its end. */
    public record Span(double from, double to) {
    }
}
