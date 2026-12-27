package se.eris.rrpg.remoterpg.dto;

import lombok.Builder;
import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.MapKind;
import se.eris.rrpg.remoterpg.domain.TokenSnap;

import java.util.UUID;

/**
 * A map of the campaign without its content. The board covers {@code originX..originX + worldWidth}, likewise y. The
 * placement areas are null where the map uses the default one, {@code scale} where the map's squares are as long as
 * the campaign's, and {@code tokenSnap} where tokens are put down as the campaign's {@link SessionSettings#tokenSnap()}
 * says. {@code highestAbove} and {@code deepestBelow} are how far above and below the ground the PCs and NPCs may go
 * on it, in squares. {@code gridShape} is whether its grid is squares or hexes. {@code wallsStopTokens} is whether walls
 * stop the tokens the players drag across them. {@code exploreAlongWay} is whether what a PC sees on its way is explored
 * too, while the fog is worked out by itself. {@code kind} is what the map is for.
 */
@Builder(toBuilder = true)
public record MapDto(UUID id, String name, UUID mapImageId, boolean fogEnabled, boolean autoRecalculateFog,
                     boolean revealed, int originX, int originY, int worldWidth, int worldHeight,
                     boolean showGrid, String gridColor,
                     double imageScale, int imageOffsetX, int imageOffsetY,
                     double gridOpacity, String backgroundColor, int defaultVisionRadius, int sortOrder,
                     boolean turnsEnabled, int turn, boolean statesEnabled, boolean stateTurnsGmOnly,
                     AreaDto pcArea, AreaDto npcArea, AreaDto objectArea, boolean dark, String ambientLight,
                     int ambientSight, boolean bakedLighting, boolean hatching, String hatchingColor,
                     SquareScale scale, TokenSnap tokenSnap, int highestAbove, int deepestBelow,
                     GridShape gridShape, boolean wallsStopTokens, boolean wallsRouteTokens,
                     boolean exploreAlongWay, MapKind kind) {

    public static @NonNull MapDto from(GameMap m) {
        return new MapDto(m.getId(), m.getName(), m.getMapImageId(), m.isFogEnabled(), m.isAutoRecalculateFog(),
                m.isRevealed(), m.getOriginX(), m.getOriginY(), m.getWorldWidth(), m.getWorldHeight(),
                m.isShowGrid(), m.getGridColor(),
                m.getImageScale(), m.getImageOffsetX(), m.getImageOffsetY(),
                m.getGridOpacity(), m.getBackgroundColor(), m.getDefaultVisionRadius(), m.getSortOrder(),
                m.isTurnsEnabled(), m.getTurn(), m.isStatesEnabled(), m.isStateTurnsGmOnly(),
                AreaDto.from(m.getPcArea()), AreaDto.from(m.getNpcArea()), AreaDto.from(m.getObjectArea()),
                m.isDark(), m.getAmbientLight(), m.getAmbientSight(), m.isBakedLighting(), m.isHatching(),
                m.getHatchingColor(), m.getScale(), m.getTokenSnap(), m.getHighestAbove(), m.getDeepestBelow(),
                m.getGridShape(), m.isWallsStopTokens(), m.isWallsRouteTokens(),
                m.isExploreAlongWay(), m.getKind());
    }

    /**
     * The map as the players get it: without the areas for new NPCs and objects, which only the GM's tools use. A
     * player's own PC goes in the PCs' area, so they know that one.
     */
    public @NonNull MapDto forPlayers() {
        return toBuilder().npcArea(null).objectArea(null).build();
    }
}
