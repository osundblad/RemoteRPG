package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.GameMap;

import java.util.UUID;

/** A map of the campaign without its content. */
public record MapDto(UUID id, String name, UUID mapImageId, boolean fogEnabled, boolean autoRecalculateFog,
                     boolean revealed, int worldWidth, int worldHeight,
                     boolean showGrid, String gridColor,
                     double imageScale, int imageOffsetX, int imageOffsetY,
                     double gridOpacity) {

    public static MapDto from(GameMap m) {
        return new MapDto(m.getId(), m.getName(), m.getMapImageId(), m.isFogEnabled(), m.isAutoRecalculateFog(),
                m.isRevealed(), m.getWorldWidth(), m.getWorldHeight(),
                m.isShowGrid(), m.getGridColor(),
                m.getImageScale(), m.getImageOffsetX(), m.getImageOffsetY(),
                m.getGridOpacity());
    }
}
