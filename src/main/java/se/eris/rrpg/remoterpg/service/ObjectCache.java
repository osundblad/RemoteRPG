package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A campaign's objects as they were last saved, by map from the bottom of the stack up (the oldest first where they
 * share a place in it): read from the database once and kept until one of them changes, for the board's snapshot and
 * the fog. Writers keep loading their {@link MapObject} entities. Kept in step by {@link BoardCacheListener} and by
 * {@link #changed} where the database deletes objects by itself (a map's or campaign's deletion); how it is kept and
 * forgotten is {@link CampaignCache}'s.
 */
@Service
public class ObjectCache {

    private final MapObjectRepository objects;
    private final GameSessionRepository sessions;
    private final CampaignCache<Map<UUID, List<MapObjectDto>>> cache;

    public ObjectCache(MapObjectRepository objects, GameSessionRepository sessions,
                       PlatformTransactionManager transactions) {
        this.objects = objects;
        this.sessions = sessions;
        this.cache = new CampaignCache<>(transactions, this::load, Map.of());
    }

    /** The objects of a map of the campaign, from the bottom of the stack up; none for a map there is none of. */
    public List<MapObjectDto> onMap(UUID sessionId, UUID mapId) {
        return cache.get(sessionId).getOrDefault(mapId, List.of());
    }

    /**
     * The objects of a map as last committed, kept even from a transaction that writes: only for one that changes no
     * objects (see {@link CampaignCache#committed}).
     */
    public List<MapObjectDto> committedOnMap(UUID sessionId, UUID mapId) {
        return cache.committed(sessionId).getOrDefault(mapId, List.of());
    }

    /** Something of the campaign's objects changed: see {@link CampaignCache#changed}. */
    public void changed(UUID sessionId) {
        cache.changed(sessionId);
    }

    /** A deleted campaign: see {@link CampaignCache#deleted}. */
    public void deleted(UUID sessionId) {
        cache.deleted(sessionId);
    }

    private Map<UUID, List<MapObjectDto>> load(UUID sessionId) {
        if (!sessions.existsById(sessionId)) {
            return null;
        }
        Map<UUID, List<MapObjectDto>> byMap = new LinkedHashMap<>();
        objects.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparingInt(MapObject::getStackOrder).thenComparing(MapObject::getCreatedAt)
                        .thenComparing(MapObject::getId))
                .forEach(o -> byMap.computeIfAbsent(o.getMapId(), _ -> new ArrayList<>()).add(MapObjectDto.from(o)));
        return TokenCache.frozen(byMap);
    }

    /** How many times a campaign was read from the database, for tests. */
    long loads() {
        return cache.loads();
    }
}
