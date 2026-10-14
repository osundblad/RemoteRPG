package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * A map with its content, already filtered for the requester: players do not get hidden NPC tokens, unexplored
 * drawings, walls or secret doors.
 */
public record MapBoardDto(UUID id, String name, UUID mapImageId, boolean fogEnabled, boolean autoRecalculateFog,
                          boolean revealed, int originX, int originY, int worldWidth, int worldHeight, boolean showGrid, String gridColor, double imageScale, int imageOffsetX, int imageOffsetY, double gridOpacity,
                          List<TokenDto> tokens, List<StrokeDto> strokes, List<WallDto> walls,
                          List<NoteDto> notes, FogDto fog) {
}
