package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TravelWay;

import java.util.List;

/** A route over a travel map, traveled (the GM) or suggested (a player): the hexes after the party's, in order. */
public record TravelCommand(List<Integer> hexes, TravelWay way) {
}
