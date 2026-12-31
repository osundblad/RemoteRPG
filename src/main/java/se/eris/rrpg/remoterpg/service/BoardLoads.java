package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.security.LetIn;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;

/**
 * Has each participant load a few boards at a time. What is lit on a campaign's maps is worked out for one load after
 * another (see {@link FogThreads}), so somebody who asked for many at once would have the others of the campaign wait
 * behind all of them. Those past the first few wait here instead, in the order they came, without a transaction and so
 * without a connection to the database. None is refused: a browser has one or two under way.
 */
@Component
public class BoardLoads {

    /** How many loads of a participant are under way at once: a GM's own board and their player view. */
    static final int AT_ONCE = 2;

    private final Runnable stillLetIn;
    /** Those with loads under way or waiting; one is forgotten once they have none. */
    private final Map<UUID, Loads> loads = new ConcurrentHashMap<>();

    @Autowired
    public BoardLoads(LetIn letIn) {
        this(() -> HeavyWork.requireStillLetIn(letIn));
    }

    /** {@code stillLetIn} refuses a request that no longer counts as it was let in, once it has waited. */
    BoardLoads(Runnable stillLetIn) {
        this.stillLetIn = stillLetIn;
    }

    /** A participant's places, and how many of their requests hold this entry. */
    private static final class Loads {
        private final Semaphore places = new Semaphore(AT_ONCE, true);
        /** Changed only in the map's own atomic steps for the participant. */
        private int holders;
    }

    /** What {@code load} gives, once the participant has fewer than {@link #AT_ONCE} others under way. */
    public <T> T of(UUID participantId, Supplier<T> load) {
        Loads mine = loads.compute(participantId, (_, known) -> {
            Loads held = known == null ? new Loads() : known;
            held.holders++;
            return held;
        });
        try {
            boolean waited = !mine.places.tryAcquire();
            if (waited) {
                mine.places.acquireUninterruptibly();
            }
            try {
                if (waited) {
                    stillLetIn.run();
                }
                return load.get();
            } finally {
                mine.places.release();
            }
        } finally {
            loads.computeIfPresent(participantId, (_, held) -> --held.holders == 0 ? null : held);
        }
    }

    /** How many participants have loads under way or waiting. */
    int participants() {
        return loads.size();
    }

    /** How many of the participant's wait. */
    int waiting(UUID participantId) {
        Loads mine = loads.get(participantId);
        return mine == null ? 0 : mine.places.getQueueLength();
    }
}
