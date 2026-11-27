package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.PlacementArea;

/** A rectangle of a map in board pixels: a placement area for new PCs, NPCs or objects. */
public record AreaDto(int x, int y, int width, int height) {

    /** The area, or null for a map that uses the default one. */
    public static AreaDto from(PlacementArea area) {
        return area == null ? null : new AreaDto(area.x(), area.y(), area.width(), area.height());
    }

    public PlacementArea toArea() {
        return new PlacementArea(x, y, width, height);
    }
}
