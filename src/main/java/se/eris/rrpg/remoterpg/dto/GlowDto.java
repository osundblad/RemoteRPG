package se.eris.rrpg.remoterpg.dto;

/**
 * Where a light of a dark map shines, for drawing: from ({@code x}, {@code y}) as far as {@code radius} board pixels within
 * the polygon (Base64 encoded big-endian 32-bit floats: x, y of each corner). The players' reaches only as far as they have
 * explored.
 */
public record GlowDto(double x, double y, double radius, String color, double intensity, String polygon) {
}
