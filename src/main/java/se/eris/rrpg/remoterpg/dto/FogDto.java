package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;

/**
 * Fog bitmaps for rendering: bit {@code row * cols + col} of the Base64 encoded little-endian bit arrays says
 * whether that cell is visible right now, or has been explored. Cell (0, 0) starts at the board's top left corner
 * {@code (originX, originY)}. The clients draw the edge of the view from these cells and the walls they know: the exact
 * fields of vision are sent to nobody, since their corners tell where walls the PCs have not seen end.
 * {@code knownWalls} is what the players know of the walls: only the GM gets it, and it is null for the players, whom it
 * would tell the ids of hidden secret doors.
 */
public record FogDto(int originX, int originY, int cellSize, int cols, int rows, String visible, String explored,
                     @Nullable List<KnownWallDto> knownWalls) {
}
