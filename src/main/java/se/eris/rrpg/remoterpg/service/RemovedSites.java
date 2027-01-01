package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.TravelSite;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * The ids of the sites taken off the travel maps lately, by map. A GM puts a site back by saving it again with its id,
 * so until it is too late for that no other map may take the id: the players know it, and one of them may be the GM of
 * another campaign. How long its texts were is kept too, as it may come back with them when less is taken by then
 * ({@link Limits}), whether it was hidden from the players, and whether they knew of it. Kept in this server's memory
 * only (see "One instance" in CLAUDE.md).
 */
@Component
class RemovedSites {

    /** How long a site can be put back. */
    static final Duration KEEP = Duration.ofMinutes(30);
    /** How many ids a map keeps, the latest. */
    static final int KEPT = TravelMaps.MAX_SITES;

    /** When a site was taken off, how long its texts were, whether it was hidden, and whether the players knew of it. */
    private record Removed(Instant at, SiteLengths lengths, boolean hidden, boolean known) {
    }

    private final Clock clock;
    private final ConcurrentMap<UUID, Map<UUID, Removed>> byMap = new ConcurrentHashMap<>();

    @Autowired
    RemovedSites() {
        this(Clock.systemUTC());
    }

    RemovedSites(Clock clock) {
        this.clock = clock;
    }

    /**
     * Keeps what is needed of a site about to be taken off the map, {@code known} to the players or not; the campaign's
     * turn is held.
     */
    void keep(UUID mapId, TravelSite site, boolean known) {
        byMap.compute(mapId, (_, kept) -> {
            Map<UUID, Removed> ids = kept == null ? new ConcurrentHashMap<>() : kept;
            ids.put(site.getId(), new Removed(clock.instant(), SiteLengths.of(site), site.isHidden(), known));
            if (ids.size() > KEPT) {
                ids.entrySet().stream().min(Map.Entry.comparingByValue(Comparator.comparing(Removed::at))).ifPresent(old -> ids.remove(old.getKey()));
            }
            return ids;
        });
    }

    /** How long the texts of the site were when it was taken off this map; none when it was not, or long ago. */
    @NonNull SiteLengths lengthsOf(UUID mapId, UUID siteId) {
        Removed site = byMap.getOrDefault(mapId, Map.of()).get(siteId);
        return site == null ? SiteLengths.NONE : site.lengths();
    }

    /**
     * Whether the site, taken off this map and now put back in a hex the players have explored or not, is theirs to know
     * of again: it was not hidden, and where they would see it at once they knew it. Never one taken off long ago, as
     * nobody here knows any more whether it was hidden.
     */
    boolean mayBeShownAgain(UUID mapId, UUID siteId, boolean explored) {
        Removed site = byMap.getOrDefault(mapId, Map.of()).get(siteId);
        return site != null && !site.hidden() && (site.known() || !explored);
    }

    /** Whether the site was taken off this map, and can be put back. */
    boolean isKept(UUID mapId, UUID siteId) {
        return byMap.getOrDefault(mapId, Map.of()).containsKey(siteId);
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
            ids.values().removeIf(site -> site.at().isBefore(oldest));
            return ids.isEmpty() ? null : ids;
        }));
    }

    /** How many ids are kept, for tests. */
    int kept() {
        return byMap.values().stream().mapToInt(Map::size).sum();
    }
}
