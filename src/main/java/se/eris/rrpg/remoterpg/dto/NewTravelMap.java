package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;

/** The travel map to make: how many hexes across and down, flat or pointy top, and the terrain it is all of at first. */
public record NewTravelMap(int columns, int rows, GridShape shape, TravelTerrain terrain) {
}
