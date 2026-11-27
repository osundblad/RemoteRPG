package se.eris.rrpg.remoterpg.ws;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;
import java.util.function.LongSupplier;

/**
 * How often a participant may ping a map and roll dice, so holding a key or clicking fast cannot flood the table or the
 * dice log. Kept in this server's memory (see "One instance" in CLAUDE.md).
 */
@Component
public class CommandThrottles {

    /** A participant pings at most this often. */
    static final long PING_INTERVAL_MS = 400;
    /** A participant rolls at most this often, so a stuck key cannot flood the dice log. */
    static final long ROLL_INTERVAL_MS = 250;
    /** How long a participant's last ping or roll is remembered. */
    static final long FORGET_AFTER_MS = 60_000;

    /** When each participant last pinged. */
    private final MinInterval<UUID> pings;
    /** When each participant last rolled. */
    private final MinInterval<UUID> rolls;

    @Autowired
    public CommandThrottles() {
        this(System::currentTimeMillis);
    }

    CommandThrottles(LongSupplier clock) {
        this.pings = new MinInterval<>(PING_INTERVAL_MS, clock);
        this.rolls = new MinInterval<>(ROLL_INTERVAL_MS, clock);
    }

    /** Whether the participant's ping goes out: not sooner than {@link #PING_INTERVAL_MS} after the last. */
    public boolean ping(UUID participantId) {
        return pings.allow(participantId);
    }

    /** Refuses the participant's roll with 429 when it comes sooner than {@link #ROLL_INTERVAL_MS} after the last. */
    public void roll(UUID participantId) {
        if (!rolls.allow(participantId)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Rolling too fast, wait a moment");
        }
    }

    /**
     * Forgets the times of pings and rolls older than a minute, so the maps do not keep an entry for every participant
     * there has ever been. Only the last few hundred milliseconds matter.
     */
    @Scheduled(fixedRate = FORGET_AFTER_MS)
    public void forget() {
        pings.forgetOlderThan(FORGET_AFTER_MS);
        rolls.forgetOlderThan(FORGET_AFTER_MS);
    }

    /** How many participants are remembered, for tests. */
    int remembered() {
        return pings.size() + rolls.size();
    }
}
