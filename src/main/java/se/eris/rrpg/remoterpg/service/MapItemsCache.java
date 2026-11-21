package se.eris.rrpg.remoterpg.service;

import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

/**
 * A campaign's things of one kind (walls, objects, drawings, notes) as they were last saved, by map in the order the
 * board draws them: read from the database once, as records, and kept until one of them changes. Writers keep loading
 * their entities. Kept in step by {@link BoardCacheListener} and by {@link BoardCaches} where the database deletes them
 * by itself; how it is kept and forgotten is {@link CampaignCache}'s.
 *
 * @param <E> the entity
 * @param <D> the record kept of it, never to be changed (nor an array in it)
 */
public abstract class MapItemsCache<E, D> {

    private final GameSessionRepository sessions;
    private final Function<UUID, List<E>> read;
    private final Comparator<E> order;
    private final Function<E, UUID> mapOf;
    private final Function<E, D> record;
    private final CampaignCache<Map<UUID, List<D>>> cache;

    /**
     * {@code read} gives every one of a campaign's, {@code order} the order a map's are drawn in, {@code mapOf} the
     * map one is on, {@code record} what is kept of it.
     */
    protected MapItemsCache(GameSessionRepository sessions, PlatformTransactionManager transactions,
                            Function<UUID, List<E>> read, Comparator<E> order, Function<E, UUID> mapOf,
                            Function<E, D> record) {
        this.sessions = sessions;
        this.read = read;
        this.order = order;
        this.mapOf = mapOf;
        this.record = record;
        this.cache = new CampaignCache<>(transactions, this::load, Map.of());
    }

    /** Those of a map of the campaign, in the board's order; none for a map or campaign there is none of. */
    public List<D> onMap(UUID sessionId, UUID mapId) {
        return cache.get(sessionId).getOrDefault(mapId, List.of());
    }

    /**
     * Those of a map as last committed, kept even from a transaction that writes: only for one that changes none of
     * them (see {@link CampaignCache#committed}).
     */
    public List<D> committedOnMap(UUID sessionId, UUID mapId) {
        return cache.committed(sessionId).getOrDefault(mapId, List.of());
    }

    /** Something of the campaign's changed: see {@link CampaignCache#changed}. */
    public void changed(UUID sessionId) {
        cache.changed(sessionId);
    }

    /** A deleted campaign: see {@link CampaignCache#deleted}. */
    public void deleted(UUID sessionId) {
        cache.deleted(sessionId);
    }

    private Map<UUID, List<D>> load(UUID sessionId) {
        if (!sessions.existsById(sessionId)) {
            return null;
        }
        Map<UUID, List<D>> byMap = new LinkedHashMap<>();
        read.apply(sessionId).stream().sorted(order)
                .forEach(e -> byMap.computeIfAbsent(mapOf.apply(e), _ -> new ArrayList<>()).add(record.apply(e)));
        return TokenCache.frozen(byMap);
    }

    /** How many times a campaign was read from the database, for tests. */
    long loads() {
        return cache.loads();
    }
}
