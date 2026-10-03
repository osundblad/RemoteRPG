package se.eris.rrpg.remoterpg.dto;

/**
 * Fog bitmaps for rendering: bit {@code row * cols + col} of the Base64 encoded little-endian bit arrays says
 * whether that cell is visible right now, or has been explored.
 */
public record FogDto(int cellSize, int cols, int rows, String visible, String explored) {
}
