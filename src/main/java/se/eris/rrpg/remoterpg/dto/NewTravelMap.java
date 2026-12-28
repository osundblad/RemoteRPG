package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;

/**
 * The travel map to make: how many hexes across and down, flat or pointy top, and the terrain it is all of at first.
 * {@code picture} is what the GM will paint it over, null for nothing.
 */
public record NewTravelMap(int columns, int rows, GridShape shape, TravelTerrain terrain,
                           @Nullable TravelPicture picture) {
}
