package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.UUID;

/**
 * Published (and delivered after the transaction commits) when the fog state, fog rules or visibility of a map
 * changed. {@code gm} and {@code players} are the events to send to each audience; either may be null. {@code fresh}
 * is what a recalculation computed, for the fog cache to keep rather than read back; null for other changes.
 */
public record FogChanged(UUID sessionId, UUID mapId, BoardEvent gm, BoardEvent players, FogService.Fresh fresh) {

    public FogChanged(UUID sessionId, UUID mapId, BoardEvent gm, BoardEvent players) {
        this(sessionId, mapId, gm, players, null);
    }
}
