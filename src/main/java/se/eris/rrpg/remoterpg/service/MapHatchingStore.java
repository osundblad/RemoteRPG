package se.eris.rrpg.remoterpg.service;

import java.util.Collection;
import java.util.UUID;

/**
 * Which maps the GM has drawn with Dyson hatching: the rock outside the walls hatched on the board, as on Dyson Logos's
 * maps, for everybody who sees the map (each browser draws it from what it knows of the map).
 */
public interface MapHatchingStore {

    /** Whether the map is drawn with hatching; not until the GM turns it on. */
    boolean isOn(UUID mapId);

    /** Turns the map's hatching on or off. */
    void set(UUID mapId, boolean on);

    /** Forgets the maps, once they are deleted. */
    void forget(Collection<UUID> mapIds);
}
