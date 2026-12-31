package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * The sites of travel maps that a move hid from the players, so that taking the move back shows them again. One a GM has
 * hidden or shown since is none of them: it stays as the GM wanted it. Kept in this server's memory only (see "One
 * instance" in CLAUDE.md): one no longer known here stays hidden until a GM shows it.
 */
@Component
class SitesHiddenByMoves {

    /** How long a move that hid a site can show it again as it is taken back. */
    static final Duration KEEP = Duration.ofDays(1);

    private final Clock clock;
    /** When a move hid each site, by map and then by its id; a map without any is let go of. */
    private final ConcurrentMap<UUID, Map<UUID, Instant>> byMap = new ConcurrentHashMap<>();

    @Autowired
    SitesHiddenByMoves() {
        this(Clock.systemUTC());
    }

    SitesHiddenByMoves(Clock clock) {
        this.clock = clock;
    }

    /** A move hid the site; the campaign's turn is held, as for the rest. */
    void add(UUID mapId, UUID siteId) {
        byMap.compute(mapId, (_, known) -> {
            Map<UUID, Instant> hidden = known == null ? new ConcurrentHashMap<>() : known;
            hidden.put(siteId, clock.instant());
            return hidden;
        });
    }

    /** Whether it was a move that hid the site, and nobody has hidden or shown it since. */
    boolean contains(UUID mapId, UUID siteId) {
        return byMap.getOrDefault(mapId, Map.of()).containsKey(siteId);
    }

    /** The site is gone, or whether it is hidden is as a GM wants it. */
    void forget(UUID mapId, UUID siteId) {
        byMap.computeIfPresent(mapId, (_, hidden) -> {
            hidden.remove(siteId);
            return hidden.isEmpty() ? null : hidden;
        });
    }

    /** Forgets the sites of deleted maps. */
    void forgetMaps(Collection<UUID> mapIds) {
        mapIds.forEach(byMap::remove);
    }

    /** Lets go of those hidden long ago. */
    @Scheduled(fixedRate = 60_000)
    void sweep() {
        Instant oldest = clock.instant().minus(KEEP);
        byMap.keySet().forEach(mapId -> byMap.computeIfPresent(mapId, (_, hidden) -> {
            hidden.values().removeIf(at -> at.isBefore(oldest));
            return hidden.isEmpty() ? null : hidden;
        }));
    }

    /** How many maps are kept, for tests. */
    int maps() {
        return byMap.size();
    }
}
