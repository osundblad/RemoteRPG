package se.eris.rrpg.remoterpg.ws;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.UUID;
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

    private final MinInterval<Key> relayed;

    public DragRelays() {
        this(System::currentTimeMillis);
    }

    DragRelays(LongSupplier clock) {
        this.relayed = new MinInterval<>(MIN_INTERVAL_MS, clock);
    }

    /** Whether to pass on this position of the participant's drag of the item. */
    public boolean allow(UUID participantId, UUID itemId, boolean done) {
        Key key = new Key(participantId, itemId);
        if (done) {
            relayed.forget(key);
            return true;
        }
        return relayed.allow(key);
    }

    /**
     * Forgets the participant's drag of the item: a move of it that was let through was then refused (the item is not
     * there, say), so nothing of it went out to pace.
     */
    public void forget(UUID participantId, UUID itemId) {
        relayed.forget(new Key(participantId, itemId));
    }

    /** Forgets drags that stopped without a final position (e.g. a closed tab). */
    @Scheduled(fixedRate = FORGET_AFTER_MS)
    public void sweep() {
        relayed.forgetOlderThan(FORGET_AFTER_MS);
    }

    int tracked() {
        return relayed.size();
    }
}
