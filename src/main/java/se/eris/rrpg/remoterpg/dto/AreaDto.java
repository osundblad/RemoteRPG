package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.PlacementArea;

/** A rectangle of a map in board pixels: a placement area for new PCs, NPCs or objects. */
public record AreaDto(int x, int y, int width, int height) {

    /** The area, or null for a map that uses the default one. */
    public static @Nullable AreaDto from(@Nullable PlacementArea area) {
        return area == null ? null : new AreaDto(area.x(), area.y(), area.width(), area.height());
    }

    public @NonNull PlacementArea toArea() {
        return new PlacementArea(x, y, width, height);
    }
}
