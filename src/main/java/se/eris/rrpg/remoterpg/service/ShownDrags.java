package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The tokens and objects the players were shown under way in a drag. Such a position is only relayed, never stored, so
 * where the token or object is stored does not tell that they have it on their boards: an NPC dragged through their
 * sight and put down out of it must go from there, while of one they never saw they are to hear nothing. In memory
 * only, until the drag ends (which one left unfinished does too, see {@code AbandonedDrags}) or its map or campaign is
 * gone.
 */
@Component
public class ShownDrags {

    /** The map of each token and object shown. */
    private final Map<UUID, UUID> maps = new ConcurrentHashMap<>();

    /**
     * The event as {@code PlayerFilter} is to have it: one that ends what a drag showed of its token or object says that the
     * players knew it.
     */
    public @NonNull BoardEvent before(BoardEvent event) {
        if (event.gmOnly()) {
            return event; // the players hear nothing of it: what the drag showed them stands
        }
        UUID shown = switch (event.type()) {
            case TOKEN_MOVED -> event.settled() ? event.token().id() : null;
            case TOKEN_UPDATED -> event.token().id();
            case TOKEN_REMOVED -> event.tokenId();
            case OBJECT_MOVED -> event.settled() ? event.object().id() : null;
            case OBJECT_UPDATED -> event.object().id();
            case OBJECT_REMOVED -> event.objectId();
            default -> null;
        };
        return shown != null && maps.remove(shown) != null ? event.knownToPlayers() : event;
    }

    /** Notes what the players are sent of the event (null: nothing). */
    public void sent(BoardEvent event, @Nullable BoardEvent forPlayers) {
        if (forPlayers != null && forPlayers.type() == EventType.TOKEN_MOVED && !forPlayers.settled()) {
            maps.put(forPlayers.token().id(), forPlayers.mapId());
        } else if (forPlayers != null && forPlayers.type() == EventType.OBJECT_MOVED && !forPlayers.settled()) {
            maps.put(forPlayers.object().id(), forPlayers.mapId());
        } else if (event.type() == EventType.MAP_REMOVED
                || event.type() == EventType.MAP_UPDATED && !event.map().revealed()) {
            forget(List.of(event.mapId()));
        }
    }

    /** What was shown on the maps is forgotten: they are hidden from the players, or gone. */
    public void forget(Collection<UUID> mapIds) {
        maps.values().removeIf(mapIds::contains);
    }

    int shown() {
        return maps.size();
    }
}
