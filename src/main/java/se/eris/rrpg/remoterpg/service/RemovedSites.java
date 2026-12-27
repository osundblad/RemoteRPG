package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * The ids of the sites taken off the travel maps lately, by map. A GM puts a site back by saving it again with its id,
 * so until it is too late for that no other map may take the id: the players know it, and one of them may be the GM of
 * another campaign. Kept in this server's memory only (see "One instance" in CLAUDE.md).
 */
@Component
class RemovedSites {

    /** How long a site can be put back. */
    static final Duration KEEP = Duration.ofMinutes(30);
    /** How many ids a map keeps, the latest. */
    static final int KEPT = TravelMaps.MAX_SITES;

    private final Clock clock;
    private final ConcurrentMap<UUID, Map<UUID, Instant>> byMap = new ConcurrentHashMap<>();

    @Autowired
    RemovedSites() {
        this(Clock.systemUTC());
    }

    RemovedSites(Clock clock) {
        this.clock = clock;
    }

    /** Keeps the id of a site about to be taken off the map; the campaign's turn is held. */
    void keep(UUID mapId, UUID siteId) {
        byMap.compute(mapId, (_, kept) -> {
            Map<UUID, Instant> ids = kept == null ? new ConcurrentHashMap<>() : kept;
            ids.put(siteId, clock.instant());
            if (ids.size() > KEPT) {
                ids.entrySet().stream().min(Map.Entry.comparingByValue()).ifPresent(old -> ids.remove(old.getKey()));
            }
            return ids;
        });
    }

    /** Whether the id is kept for a site of another map than this. */
    boolean isKeptElsewhere(UUID mapId, UUID siteId) {
        return byMap.entrySet().stream()
                .anyMatch(kept -> !kept.getKey().equals(mapId) && kept.getValue().containsKey(siteId));
    }

    /** Lets go of those it is too late to put back. */
    @Scheduled(fixedRate = 60_000)
    void sweep() {
        Instant oldest = clock.instant().minus(KEEP);
        byMap.keySet().forEach(mapId -> byMap.computeIfPresent(mapId, (_, ids) -> {
            ids.values().removeIf(at -> at.isBefore(oldest));
            return ids.isEmpty() ? null : ids;
        }));
    }

    /** How many ids are kept, for tests. */
    int kept() {
        return byMap.values().stream().mapToInt(Map::size).sum();
    }
}
