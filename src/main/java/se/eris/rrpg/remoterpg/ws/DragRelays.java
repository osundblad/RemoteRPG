package se.eris.rrpg.remoterpg.ws;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * Paces what a drag sends while it is under way. The app sends a dragged token, object or note at most every 40 ms;
 * the in-between positions a client sends faster than {@link #MIN_INTERVAL_MS}, per participant and item, are dropped
 * instead of being passed on to everybody. Where the drag ends ({@code done}) always goes through.
 */
@Component
public class DragRelays {

    /** Somewhat below the app's own 40 ms, so a busy network that bunches messages does not drop real ones. */
    static final long MIN_INTERVAL_MS = 30;
    /** How long an idle entry is kept before the sweep forgets it. */
    static final long FORGET_AFTER_MS = 60_000;

    private record Key(UUID participantId, UUID itemId) {
    }

    private final ConcurrentMap<Key, Long> lastRelayed = new ConcurrentHashMap<>();
    private final LongSupplier clock;

    public DragRelays() {
        this(System::currentTimeMillis);
    }

    DragRelays(LongSupplier clock) {
        this.clock = clock;
    }

    /** Whether to pass on this position of the participant's drag of the item. */
    public boolean allow(UUID participantId, UUID itemId, boolean done) {
        Key key = new Key(participantId, itemId);
        if (done) {
            lastRelayed.remove(key);
            return true;
        }
        long now = clock.getAsLong();
        boolean[] allowed = {false};
        lastRelayed.compute(key, (_, previous) -> {
            if (previous != null && now - previous < MIN_INTERVAL_MS) {
                return previous;
            }
            allowed[0] = true;
            return now;
        });
        return allowed[0];
    }

    /** Forgets drags that stopped without a final position (e.g. a closed tab). */
    @Scheduled(fixedRate = FORGET_AFTER_MS)
    public void sweep() {
        long cutoff = clock.getAsLong() - FORGET_AFTER_MS;
        lastRelayed.values().removeIf(at -> at < cutoff);
    }

    int tracked() {
        return lastRelayed.size();
    }
}
