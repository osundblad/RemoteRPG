package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TravelWay;

import java.util.List;
import java.util.UUID;

/**
 * A route over a travel map for a party (null: the first), traveled (the GM) or suggested (a player): the hexes after the
 * party's, in order.
 */
public record TravelCommand(List<Integer> hexes, TravelWay way, @Nullable UUID partyId) {
}
