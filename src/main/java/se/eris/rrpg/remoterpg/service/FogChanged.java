package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.UUID;

/**
 * Published (and delivered after the transaction commits) when the fog state, fog rules or visibility of a map
 * changed. {@code gm} and {@code players} are the events to send to each audience; either may be null.
 */
public record FogChanged(UUID sessionId, UUID mapId, BoardEvent gm, BoardEvent players) {
}
