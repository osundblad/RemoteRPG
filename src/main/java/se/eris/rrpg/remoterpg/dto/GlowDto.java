package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.jspecify.annotations.Nullable;

/**
 * Where a light of a dark map shines, for drawing: from ({@code x}, {@code y}) as far as {@code radius} board pixels, on
 * the cells it lights. Those are fog cells, {@code cellSize} pixels wide, in a box of {@code cols} by {@code rows} of
 * them whose top left corner is at ({@code left}, {@code top}). Which of them are lit is said by the shorter of two, the
 * other being null: {@code runs}, as {@link se.eris.rrpg.remoterpg.fog.FogGrid.Patch#toRuns} writes them, or
 * {@code cells}, where bit {@code row * cols + col} of the Base64 encoded little-endian bit array is a cell's. The
 * players' are only cells they have explored, and
 * the box is no larger than those. The exact polygon is sent to nobody, since its corners tell where walls end.
 * Players who do not know where a light stands get one as bright on all of its cells: from the middle of the box, with a
 * radius that is much larger than it.
 */
public record GlowDto(double x, double y, double radius, String color, double intensity, int left, int top,
                      int cellSize, int cols, int rows, @Nullable String cells, @Nullable String runs) {

    /** Always empty: a browser tab still on the version before this one looks for a polygon here, and fails without. */
    @JsonProperty("polygon")
    public String polygon() {
        return "";
    }
}
