package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;

import java.util.Collection;
import java.util.Optional;
import java.util.UUID;

/**
 * The background designs of the maps: what each map's background was generated from, so the GM can open it again,
 * change it and generate it anew.
 */
public interface BackgroundDesignStore {

    /** The map's design; none until one is saved. */
    Optional<BackgroundDesignDto> find(UUID mapId);

    /** Keeps the design as the map's, in place of the one it had. */
    void save(UUID mapId, BackgroundDesignDto design);

    /** Forgets the maps' designs, once the maps are deleted. */
    void forget(Collection<UUID> mapIds);
}
