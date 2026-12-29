package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.List;
import java.util.UUID;

/**
 * Published (and delivered after the transaction commits) when PCs in parties of travel maps were deleted, put back
 * or given to somebody else, so that the players are told anew whose PCs are in them: one event a map. {@code events}
 * are sent to the campaign as any board event is.
 */
public record PartyPlayersChanged(UUID sessionId, List<BoardEvent> events) {
}
