package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * New values for some hexes of a travel map: a stroke of the GM's brush, or its undo. {@code hexes} are their numbers,
 * and each layer has their values in that order, as Base64 bytes like {@link TravelDto}'s; a layer left out (null) stays
 * as it is. {@code painted} is 1 for a hex the GM has painted, else 0; the players are not told.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record TravelHexes(List<Integer> hexes, byte[] terrain, byte[] vegetation, byte[] altitude, byte[] lines,
                          byte[] sideRoads, byte[] painted) {
}
