package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** The GM marks hexes of a travel map, by their numbers, as explored by the players or as not. */
public record ExploreHexesCommand(List<Integer> hexes, boolean explored) {
}
