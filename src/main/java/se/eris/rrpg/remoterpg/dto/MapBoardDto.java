package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.MapKind;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import java.util.List;
import java.util.UUID;

/**
 * A map with its content, already filtered for the requester: players do not get hidden NPC tokens, unexplored
 * drawings, walls, secret doors, objects or floors, nor the areas for new NPCs and objects, and {@code glows} only as
 * far as they have explored. {@code combat}
 * is the fight on the map, null when there is none; players get what they may know of it. {@code combatLog} is its
 * log, oldest first, without the GM's lines for players; empty without a fight. {@code hatching} is whether the map is
 * drawn with Dyson hatching, which each viewer draws from what they know of the map, in {@code hatchingColor} (null:
 * the colors of the walls). {@code scale} is how long a square is on the map, null where it is as long as the
 * campaign's, and {@code tokenSnap} where tokens may be put down on it, null where the campaign's says.
 * {@code highestAbove} and {@code deepestBelow} are how far above and below the ground the PCs and NPCs may go on it,
 * in squares. {@code gridShape} is whether its grid is squares or hexes. {@code wallsStopTokens} is whether walls stop
 * the tokens the players drag across them. {@code exploreAlongWay} is whether what a PC sees on its way is explored too,
 * while the fog is worked out by itself. {@code kind} is what the map is for, and {@code travel} what is on a travel
 * map, as far as the players have explored it; null for another map.
 */
public record MapBoardDto(UUID id, String name, UUID mapImageId, boolean fogEnabled, boolean autoRecalculateFog,
                          boolean revealed, int originX, int originY, int worldWidth, int worldHeight, boolean showGrid, String gridColor, double imageScale, int imageOffsetX, int imageOffsetY, double gridOpacity,
                          String backgroundColor, int defaultVisionRadius, int sortOrder,
                          boolean turnsEnabled, int turn, boolean statesEnabled, boolean stateTurnsGmOnly,
                          AreaDto pcArea, AreaDto npcArea, AreaDto objectArea,
                          boolean dark, String ambientLight, int ambientSight, boolean bakedLighting, boolean hatching,
                          String hatchingColor, SquareScale scale, TokenSnap tokenSnap, int highestAbove,
                          int deepestBelow, GridShape gridShape, boolean wallsStopTokens,
                          boolean wallsRouteTokens, boolean exploreAlongWay, MapKind kind, TravelDto travel,
                          List<TokenDto> tokens, List<StrokeDto> strokes, List<WallDto> walls,
                          List<NoteDto> notes, List<MapObjectDto> objects, FogDto fog, List<GlowDto> glows,
                          List<FloorDto> floors, CombatDto combat, List<CombatLogLine> combatLog) {
}
