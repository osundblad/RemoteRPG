package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TravelWay;

import java.util.List;
import java.util.UUID;

/** Where a player suggests that a party goes: the hexes after the one it is in, in order, on foot or by boat. */
public record TravelSuggestionDto(UUID participantId, List<Integer> hexes, TravelWay way, UUID partyId) {
}
