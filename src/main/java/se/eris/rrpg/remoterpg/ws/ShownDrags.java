package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The tokens the players were shown under way in a drag. Such a position is only relayed, never stored, so where the
 * token is stored does not tell that they have it on their boards: an NPC dragged through their sight and put down out
 * of it must go from there, while of one they never saw they are to hear nothing. In memory only, until the drag ends
 * (which one left unfinished does too, see {@link AbandonedDrags}).
 */
@Component
public class ShownDrags {

    /** The map of each token shown. */
    private final Map<UUID, UUID> maps = new ConcurrentHashMap<>();

    /**
     * The event as {@link PlayerFilter} is to have it: one that ends what a drag showed of its token says that the
     * players knew it.
     */
    @NonNull BoardEvent before(BoardEvent event) {
        UUID token = switch (event.type()) {
            case TOKEN_MOVED -> event.settled() ? event.token().id() : null;
            case TOKEN_UPDATED -> event.token().id();
            case TOKEN_REMOVED -> event.tokenId();
            default -> null;
        };
        return token != null && maps.remove(token) != null ? event.knownToPlayers() : event;
    }

    /** Notes what the players are sent of the event (null: nothing). */
    void sent(BoardEvent event, @Nullable BoardEvent forPlayers) {
        if (forPlayers != null && forPlayers.type() == EventType.TOKEN_MOVED && !forPlayers.settled()) {
            maps.put(forPlayers.token().id(), forPlayers.mapId());
        } else if (event.type() == EventType.MAP_REMOVED
                || event.type() == EventType.MAP_UPDATED && !event.map().revealed()) {
            maps.values().removeIf(event.mapId()::equals);
        }
    }

    int shown() {
        return maps.size();
    }
}
