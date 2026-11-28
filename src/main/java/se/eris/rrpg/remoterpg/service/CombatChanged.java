package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.List;
import java.util.UUID;

/**
 * Published (and delivered after the transaction commits) when a command of another kind changed a map's fight, or
 * what the players may know of it: a token in it deleted, or an NPC in it revealed or hidden again. {@code events} are
 * sent to the campaign as any board event is.
 */
public record CombatChanged(UUID sessionId, List<BoardEvent> events) {
}
