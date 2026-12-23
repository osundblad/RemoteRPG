package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;

/**
 * Fog bitmaps for rendering: bit {@code row * cols + col} of the Base64 encoded little-endian bit arrays says
 * whether that cell is visible right now, or has been explored. Cell (0, 0) starts at the board's top left corner
 * {@code (originX, originY)}. {@code sight} is the Base64 encoded exact field of vision of each PC (see
 * {@code Sights}), so the edge of the view can be drawn sharply. {@code litSight} (a dark map) is that of what they see
 * because it is lit: of those fields they see only the visible cells. {@code knownWalls} is what the players know of the
 * walls: only the GM gets it, and it is null for the players, whom it would tell the ids of hidden secret doors.
 */
public record FogDto(int originX, int originY, int cellSize, int cols, int rows, String visible, String explored,
                     String sight, String litSight, @Nullable List<KnownWallDto> knownWalls) {
}
