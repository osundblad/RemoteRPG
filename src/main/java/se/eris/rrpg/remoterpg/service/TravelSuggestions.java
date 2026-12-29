package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.TravelSuggestionDto;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.ConcurrentSkipListMap;
import java.util.function.Predicate;

/**
 * The routes the players suggest on the travel maps, one each on a map, from where a party is: gone when it moves, or
 * {@link #KEEP} after they were suggested ({@code ws/OldSuggestions}, which tells the boards). Kept in this server's
 * memory only (see "One instance" in CLAUDE.md).
 */
@Component
public class TravelSuggestions {

    /** How long a route is kept while the party does not move: until the next evening's play, and then some. */
    static final Duration KEEP = Duration.ofDays(2);

    /** A route, and when it was suggested. */
    private record Suggested(Instant at, TravelSuggestionDto route) {
    }

    /** A map with routes suggested on it, and the campaign it is of. */
    public record OnMap(UUID sessionId, UUID mapId) {
    }

    /** The routes suggested on a map of the campaign, by who suggests them. */
    private record Routes(UUID sessionId, Map<UUID, Suggested> byPlayer) {
    }

    private final Clock clock;
    /** By map; a map without any is let go of. */
    private final ConcurrentMap<UUID, Routes> byMap = new ConcurrentHashMap<>();

    @Autowired
    TravelSuggestions() {
        this(Clock.systemUTC());
    }

    TravelSuggestions(Clock clock) {
        this.clock = clock;
    }

    /** All the routes suggested on the map, always in the same order. */
    @NonNull List<TravelSuggestionDto> on(UUID mapId) {
        Routes routes = byMap.get(mapId);
        return routes == null ? List.of() : routes.byPlayer().values().stream().map(Suggested::route).toList();
    }

    /** Suggests a route on a map of the campaign, in place of the one the player suggested before. */
    void put(UUID sessionId, UUID mapId, TravelSuggestionDto suggestion) {
        byMap.compute(mapId, (_, known) -> {
            Routes routes = known == null ? new Routes(sessionId, new ConcurrentSkipListMap<>()) : known;
            routes.byPlayer().put(suggestion.participantId(), new Suggested(clock.instant(), suggestion));
            return routes;
        });
    }

    /** Takes a participant's route away. Whether there was one. */
    boolean remove(UUID mapId, UUID participantId) {
        Routes routes = byMap.get(mapId);
        return routes != null && routes.byPlayer().remove(participantId) != null;
    }

    /** Takes every route for a party of the map away. Whose they were. */
    @NonNull List<UUID> clear(UUID mapId, UUID partyId) {
        return removeIf(mapId, suggested -> suggested.route().partyId().equals(partyId));
    }

    /** Forgets the routes of a participant who left the campaign, on all its maps. */
    void forgetParticipant(UUID participantId) {
        byMap.values().forEach(routes -> routes.byPlayer().remove(participantId));
    }

    /** Forgets the routes on deleted maps. */
    void forgetMaps(Collection<UUID> mapIds) {
        mapIds.forEach(byMap::remove);
    }

    /** The maps with a route too old, also of campaigns nobody plays any more, and those left without any. */
    public @NonNull List<OnMap> withOld() {
        Instant oldest = oldest();
        return byMap.entrySet().stream()
                .filter(map -> map.getValue().byPlayer().isEmpty() || map.getValue().byPlayer().values().stream()
                        .anyMatch(suggested -> suggested.at().isBefore(oldest)))
                .map(map -> new OnMap(map.getValue().sessionId(), map.getKey())).toList();
    }

    /** Lets go of the routes on the map that are too old, and of the map when that leaves none. Whose they were. */
    public @NonNull List<UUID> removeOld(UUID mapId) {
        Instant oldest = oldest();
        return removeIf(mapId, suggested -> suggested.at().isBefore(oldest));
    }

    private @NonNull List<UUID> removeIf(UUID mapId, Predicate<Suggested> which) {
        List<UUID> whose = new ArrayList<>();
        byMap.computeIfPresent(mapId, (_, routes) -> {
            routes.byPlayer().values().removeIf(suggested -> {
                boolean gone = which.test(suggested);
                if (gone) {
                    whose.add(suggested.route().participantId());
                }
                return gone;
            });
            return routes.byPlayer().isEmpty() ? null : routes;
        });
        return List.copyOf(whose);
    }

    private Instant oldest() {
        return clock.instant().minus(KEEP);
    }

    /** How many maps are kept, for tests. */
    int maps() {
        return byMap.size();
    }
}
