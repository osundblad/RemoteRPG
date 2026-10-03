package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.UUID;

/**
 * Published (and delivered after the transaction commits) when the fog state or fog rules of a session changed.
 * {@code gm} and {@code players} are the events to send to each audience; either may be null.
 */
public record FogChanged(UUID sessionId, BoardEvent gm, BoardEvent players) {
}
