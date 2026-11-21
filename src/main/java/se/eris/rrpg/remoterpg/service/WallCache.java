package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A campaign's walls as they were last saved, by map in the order they were drawn: read from the database once and
 * kept until one of them changes, for the board's snapshot and the fog. Writers keep loading their {@link Wall}
 * entities. Kept in step by {@link BoardCacheListener} and by {@link #changed} where the database deletes walls by
 * itself (a map's or campaign's deletion); how it is kept and forgotten is {@link CampaignCache}'s.
 */
@Service
public class WallCache {

    private final WallRepository walls;
    private final GameSessionRepository sessions;
    private final CampaignCache<Map<UUID, List<WallDto>>> cache;

    public WallCache(WallRepository walls, GameSessionRepository sessions, PlatformTransactionManager transactions) {
        this.walls = walls;
        this.sessions = sessions;
        this.cache = new CampaignCache<>(transactions, this::load, Map.of());
    }

    /** The walls of a map of the campaign, in the order they were drawn; none for a map there is none of. */
    public List<WallDto> onMap(UUID sessionId, UUID mapId) {
        return cache.get(sessionId).getOrDefault(mapId, List.of());
    }

    /**
     * The walls of a map as last committed, kept even from a transaction that writes: only for one that changes no
     * walls (see {@link CampaignCache#committed}).
     */
    public List<WallDto> committedOnMap(UUID sessionId, UUID mapId) {
        return cache.committed(sessionId).getOrDefault(mapId, List.of());
    }

    /** Something of the campaign's walls changed: see {@link CampaignCache#changed}. */
    public void changed(UUID sessionId) {
        cache.changed(sessionId);
    }

    /** A deleted campaign: see {@link CampaignCache#deleted}. */
    public void deleted(UUID sessionId) {
        cache.deleted(sessionId);
    }

    private Map<UUID, List<WallDto>> load(UUID sessionId) {
        if (!sessions.existsById(sessionId)) {
            return null;
        }
        Map<UUID, List<WallDto>> byMap = new LinkedHashMap<>();
        walls.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparing(Wall::getCreatedAt).thenComparing(Wall::getId))
                .forEach(w -> byMap.computeIfAbsent(w.getMapId(), _ -> new ArrayList<>()).add(WallDto.from(w)));
        return TokenCache.frozen(byMap);
    }

    /** How many times a campaign was read from the database, for tests. */
    long loads() {
        return cache.loads();
    }
}
