package se.eris.rrpg.remoterpg.dto;

/**
 * Fog bitmaps for rendering: bit {@code row * cols + col} of the Base64 encoded little-endian bit arrays says
 * whether that cell is visible right now, or has been explored. {@code sight} is the Base64 encoded exact field
 * of vision of each PC (see {@code Sights}), so the edge of the view can be drawn sharply.
 */
public record FogDto(int cellSize, int cols, int rows, String visible, String explored, String sight) {
}
