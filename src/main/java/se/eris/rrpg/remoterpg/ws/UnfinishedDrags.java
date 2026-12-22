package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.service.DragKey;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * The drags under way: a token, object or note of which positions went to the others (who show it there) while its
 * final move, which stores where it ends, has not come yet. Each is kept from its first position under way to its final
 * move, so a drag that never gets one (a closed tab, a lost connection, a client that stopped sending) can be put
 * right with where the item is stored (see {@link AbandonedDrags}). Kept in memory only, like the drags themselves.
 */
@Component
public class UnfinishedDrags {

    /** One drag under way: whose, of what, on which map of which campaign, from which connection, last sent when. */
    public record Drag(UUID participantId, UUID itemId, Kind kind, UUID sessionId, UUID mapId, String socketId,
                       long lastStepAt) {
    }

    private final ConcurrentMap<DragKey, Drag> drags = new ConcurrentHashMap<>();
    private final LongSupplier clock;

    @Autowired
    public UnfinishedDrags() {
        this(System::currentTimeMillis);
    }

    UnfinishedDrags(LongSupplier clock) {
        this.clock = clock;
    }

    /**
     * A move of the participant's drag of the item went out: a position under way is kept as the drag's latest, the
     * final move ({@code done}) ends the drag.
     */
    public void moved(UUID participantId, UUID itemId, Kind kind, UUID sessionId, UUID mapId, String socketId,
                      boolean done) {
        DragKey key = new DragKey(participantId, itemId);
        if (done) {
            drags.remove(key);
        } else {
            drags.put(key, new Drag(participantId, itemId, kind, sessionId, mapId, socketId, clock.getAsLong()));
        }
    }

    /** The drags sent from the connection, e.g. as it closes. */
    public @NonNull List<Drag> from(String socketId) {
        return drags.values().stream().filter(drag -> drag.socketId().equals(socketId)).toList();
    }

    /** The drags whose last position under way came longer than {@code idleMs} ago. */
    public @NonNull List<Drag> idleFor(long idleMs) {
        long before = clock.getAsLong() - idleMs;
        return drags.values().stream().filter(drag -> drag.lastStepAt() < before).toList();
    }

    /**
     * Ends the drag, as one of {@link #from} or {@link #idleFor} found it, unless it went on meanwhile (another
     * position or its final move came): whether it was ended, and is to be put right.
     */
    public boolean end(Drag drag) {
        return drags.remove(new DragKey(drag.participantId(), drag.itemId()), drag);
    }

    /**
     * Ends the participant's drag of the item, if one is under way (its move was refused, say): the drag that was
     * ended, to be put right, or null.
     */
    public @Nullable Drag stop(UUID participantId, UUID itemId) {
        return drags.remove(new DragKey(participantId, itemId));
    }

    /** How many drags are under way. */
    int remembered() {
        return drags.size();
    }
}
