package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.GameMap;

import java.util.UUID;

/**
 * A map of the campaign without its content. The board covers {@code originX..originX + worldWidth}, likewise y. The
 * placement areas are null where the map uses the default one, and {@code scale} where the map's squares are as long
 * as the campaign's.
 */
public record MapDto(UUID id, String name, UUID mapImageId, boolean fogEnabled, boolean autoRecalculateFog,
                     boolean revealed, int originX, int originY, int worldWidth, int worldHeight,
                     boolean showGrid, String gridColor,
                     double imageScale, int imageOffsetX, int imageOffsetY,
                     double gridOpacity, String backgroundColor, int defaultVisionRadius, int sortOrder,
                     boolean turnsEnabled, int turn, boolean statesEnabled, boolean stateTurnsGmOnly,
                     AreaDto pcArea, AreaDto npcArea, AreaDto objectArea, boolean dark, String ambientLight,
                     int ambientSight, boolean bakedLighting, boolean hatching, String hatchingColor,
                     SquareScale scale) {

    public static MapDto from(GameMap m) {
        return new MapDto(m.getId(), m.getName(), m.getMapImageId(), m.isFogEnabled(), m.isAutoRecalculateFog(),
                m.isRevealed(), m.getOriginX(), m.getOriginY(), m.getWorldWidth(), m.getWorldHeight(),
                m.isShowGrid(), m.getGridColor(),
                m.getImageScale(), m.getImageOffsetX(), m.getImageOffsetY(),
                m.getGridOpacity(), m.getBackgroundColor(), m.getDefaultVisionRadius(), m.getSortOrder(),
                m.isTurnsEnabled(), m.getTurn(), m.isStatesEnabled(), m.isStateTurnsGmOnly(),
                AreaDto.from(m.getPcArea()), AreaDto.from(m.getNpcArea()), AreaDto.from(m.getObjectArea()),
                m.isDark(), m.getAmbientLight(), m.getAmbientSight(), m.isBakedLighting(), m.isHatching(),
                m.getHatchingColor(), m.getScale());
    }
}
