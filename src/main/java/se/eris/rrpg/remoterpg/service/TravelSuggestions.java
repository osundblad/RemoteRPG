package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.TravelSuggestionDto;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.ConcurrentSkipListMap;

/**
 * The routes the players suggest on the travel maps, one each on a map, from where the party is: gone when it moves, or
 * {@link #KEEP} after they were suggested. Kept in this server's memory only (see "One instance" in CLAUDE.md).
 */
@Component
public class TravelSuggestions {

    /** How long a route is kept while the party does not move: until the next evening's play, and then some. */
    static final Duration KEEP = Duration.ofDays(2);

    /** A route, and when it was suggested. */
    private record Suggested(Instant at, TravelSuggestionDto route) {
    }

    private final Clock clock;
    /** By map, the routes by who suggests them; a map without any is let go of. */
    private final ConcurrentMap<UUID, Map<UUID, Suggested>> byMap = new ConcurrentHashMap<>();

    @Autowired
    TravelSuggestions() {
        this(Clock.systemUTC());
    }

    TravelSuggestions(Clock clock) {
        this.clock = clock;
    }

    /** All the routes suggested on the map, always in the same order. */
    @NonNull List<TravelSuggestionDto> on(UUID mapId) {
        return byMap.getOrDefault(mapId, Map.of()).values().stream().map(Suggested::route).toList();
    }

    /** Suggests a route, in place of the one the player suggested before. */
    void put(UUID mapId, TravelSuggestionDto suggestion) {
        byMap.compute(mapId, (_, known) -> {
            Map<UUID, Suggested> onMap = known == null ? new ConcurrentSkipListMap<>() : known;
            onMap.put(suggestion.participantId(), new Suggested(clock.instant(), suggestion));
            return onMap;
        });
    }

    /** Takes a participant's route away. Whether there was one. */
    boolean remove(UUID mapId, UUID participantId) {
        Map<UUID, Suggested> onMap = byMap.get(mapId);
        return onMap != null && onMap.remove(participantId) != null;
    }

    /** Takes every route on the map away. Whose they were. */
    @NonNull List<UUID> clear(UUID mapId) {
        Map<UUID, Suggested> onMap = byMap.remove(mapId);
        return onMap == null ? List.of() : List.copyOf(onMap.keySet());
    }

    /** Forgets the routes of a participant who left the campaign, on all its maps. */
    void forgetParticipant(UUID participantId) {
        byMap.values().forEach(onMap -> onMap.remove(participantId));
    }

    /** Forgets the routes on deleted maps. */
    void forgetMaps(Collection<UUID> mapIds) {
        mapIds.forEach(byMap::remove);
    }

    /** Lets go of the routes too old, also of campaigns nobody plays any more, and of maps left without any. */
    @Scheduled(fixedRate = 60_000)
    void sweep() {
        Instant oldest = clock.instant().minus(KEEP);
        byMap.keySet().forEach(mapId -> byMap.computeIfPresent(mapId, (_, onMap) -> {
            onMap.values().removeIf(suggested -> suggested.at().isBefore(oldest));
            return onMap.isEmpty() ? null : onMap;
        }));
    }

    /** How many maps are kept, for tests. */
    int maps() {
        return byMap.size();
    }
}
