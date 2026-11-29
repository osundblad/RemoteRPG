package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The maps' background designs, kept in the server's memory only: a stand-in while the background generator is tried
 * out on its branch, so nothing is stored in the database. After a restart no map has a design until the GM uses one
 * again; the pictures made from them stay.
 */
@Component
public class InMemoryBackgroundDesignStore implements BackgroundDesignStore {

    private final Map<UUID, BackgroundDesignDto> designs = new ConcurrentHashMap<>();

    @Override
    public Optional<BackgroundDesignDto> find(UUID mapId) {
        return Optional.ofNullable(designs.get(mapId));
    }

    @Override
    public void save(UUID mapId, BackgroundDesignDto design) {
        designs.put(mapId, design);
    }

    @Override
    public void forget(Collection<UUID> mapIds) {
        mapIds.forEach(designs::remove);
    }
}
