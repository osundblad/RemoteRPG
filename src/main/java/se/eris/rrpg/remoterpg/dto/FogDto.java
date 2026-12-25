package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.jspecify.annotations.Nullable;

import java.util.List;

/**
 * Fog bitmaps for rendering: bit {@code row * cols + col} of the Base64 encoded little-endian bit arrays says
 * whether that cell is visible right now, or has been explored. Cell (0, 0) starts at the board's top left corner
 * {@code (originX, originY)}. The clients draw the edge of the view from these cells and the walls they know: the exact
 * fields of vision are sent to nobody, since their corners tell where walls the PCs have not seen end.
 * {@code dim} holds those of the visible cells that the PCs see without light, with all of the blocking objects in
 * view, which a dark map shows dim rather than dark; null where that was not worked out: then any of the visible ones
 * may be.
 * {@code knownWalls} is what the players know of the walls: only the GM gets it, and it is null for the players, whom it
 * would tell the ids of hidden secret doors.
 */
public record FogDto(int originX, int originY, int cellSize, int cols, int rows, String visible, String explored,
                     @Nullable String dim, @Nullable List<KnownWallDto> knownWalls) {

    /**
     * Always empty: a browser tab still on the version before this one looks for the fields of vision here. Without it
     * the tab would draw no fog at all; with none in it, it draws the fog by the cells.
     */
    @JsonProperty("sight")
    public String sight() {
        return "";
    }
}
