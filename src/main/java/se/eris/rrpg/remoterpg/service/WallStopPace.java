package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * How often a player's token may be stopped by walls ({@code WallStop}): each finished move or resize that goes
 * anywhere on a map whose walls stop the players' tokens looks at every wall of the map, many times over, so a stream
 * of them could keep the campaign's turn busy. A participant may do {@value #BURST} of them at once, and one more each
 * {@value #INTERVAL_MS} ms after that: far more than anybody drops tokens. One more is refused (429), and the client
 * loads the board again, so it shows the token where the server has it. Kept in this server's memory (see "One
 * instance" in CLAUDE.md).
 */
@Component
public class WallStopPace {

    /** How many moves stopped by walls a participant may make at once. */
    static final int BURST = 20;
    /** How long it takes, in milliseconds, before one more may be made. */
    static final long INTERVAL_MS = 100;
    /** How often the participants who have moved all they owe are forgotten. */
    static final long FORGET_EVERY_MS = 60_000;

    /**
     * For each participant, when all their moves will have been paid back: each move adds {@link #INTERVAL_MS}, from
     * now at the earliest, and a move is refused while that would be more than {@link #BURST} moves ahead.
     */
    private final ConcurrentMap<UUID, Long> paidAt = new ConcurrentHashMap<>();
    private final LongSupplier clock;

    @Autowired
    public WallStopPace() {
        this(System::currentTimeMillis);
    }

    WallStopPace(LongSupplier clock) {
        this.clock = clock;
    }

    /** Refuses the participant's move stopped by walls with 429 when they have made too many lately. */
    public void require(UUID participantId) {
        require(participantId, 1);
    }

    /** As {@link #require(UUID)}, for what looks at the walls as {@code moves} such moves do. */
    public void require(UUID participantId, int moves) {
        long owed = moves * INTERVAL_MS;
        long now = clock.getAsLong();
        boolean[] allowed = {false};
        paidAt.compute(participantId, (_, paid) -> {
            long from = paid == null ? now : Math.max(paid, now);
            if (from + owed - now > BURST * INTERVAL_MS) {
                return paid;
            }
            allowed[0] = true;
            return from + owed;
        });
        if (!allowed[0]) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Moving too fast, wait a moment");
        }
    }

    /** Forgets the participants whose moves are all paid back, so there is not an entry for everybody there has been. */
    @Scheduled(fixedRate = FORGET_EVERY_MS)
    public void forget() {
        long now = clock.getAsLong();
        paidAt.values().removeIf(paid -> paid <= now);
    }

    /** How many participants are kept, for tests. */
    int kept() {
        return paidAt.size();
    }
}
