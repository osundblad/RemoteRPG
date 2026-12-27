package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.TravelSuggestionDto;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.ConcurrentSkipListMap;

/**
 * The routes the players suggest on the travel maps, one each on a map, from where the party is: gone when it moves.
 * Kept in this server's memory only (see "One instance" in CLAUDE.md).
 */
@Component
public class TravelSuggestions {

    private final ConcurrentMap<UUID, Map<UUID, TravelSuggestionDto>> byMap = new ConcurrentHashMap<>();

    /** All the routes suggested on the map, always in the same order. */
    @NonNull List<TravelSuggestionDto> on(UUID mapId) {
        return List.copyOf(byMap.getOrDefault(mapId, Map.of()).values());
    }

    /** Suggests a route, in place of the one the player suggested before. */
    void put(UUID mapId, TravelSuggestionDto suggestion) {
        byMap.computeIfAbsent(mapId, _ -> new ConcurrentSkipListMap<>()).put(suggestion.participantId(), suggestion);
    }

    /** Takes a participant's route away. Whether there was one. */
    boolean remove(UUID mapId, UUID participantId) {
        Map<UUID, TravelSuggestionDto> onMap = byMap.get(mapId);
        return onMap != null && onMap.remove(participantId) != null;
    }

    /** Takes every route on the map away. Whose they were. */
    @NonNull List<UUID> clear(UUID mapId) {
        Map<UUID, TravelSuggestionDto> onMap = byMap.remove(mapId);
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
}
