package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The maps drawn with hatching, kept in the server's memory only: a stand-in while the feature is tried out on its
 * branch, so nothing is stored in the database. After a restart every map is drawn without it until the GM turns it on
 * again.
 */
@Component
public class InMemoryMapHatchingStore implements MapHatchingStore {

    private final Set<UUID> hatched = ConcurrentHashMap.newKeySet();

    @Override
    public boolean isOn(UUID mapId) {
        return hatched.contains(mapId);
    }

    @Override
    public void set(UUID mapId, boolean on) {
        if (on) {
            hatched.add(mapId);
        } else {
            hatched.remove(mapId);
        }
    }

    @Override
    public void forget(Collection<UUID> mapIds) {
        mapIds.forEach(hatched::remove);
    }
}
