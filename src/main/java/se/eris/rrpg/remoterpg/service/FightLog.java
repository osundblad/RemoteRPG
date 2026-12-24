package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The logs of the fights (rounds, turns, holds, waits, who joined or left, states that ran out). Every fight and its
 * lines are kept in the database for a year (see {@link FightLogRepository}), written with the campaign's next save,
 * where the past sessions are read from; the last {@link #MAX_LINES} lines of each fight going on are in memory too, by map, read back from the database after
 * a restart. A fight's log starts empty, and the board's is gone once the fight ends.
 */
@Component
public class FightLog {

    /** The most lines the board shows of a fight's log; the oldest go first. */
    static final int MAX_LINES = 200;

    private final FightLogRepository kept;
    private final Map<UUID, Going> byMap = new ConcurrentHashMap<>();

    public FightLog(FightLogRepository kept) {
        this.kept = kept;
    }

    /**
     * A fight going on on a map: its id in the database (null: none is kept there) and its latest lines; and whether
     * the database may have another going on there, whose end was not kept, or that
     * waited to be written as it was read.
     */
    private record Going(@Nullable UUID fightId, Deque<CombatLogLine> lines, boolean another) {
    }

    /** A fight starts on the map: its log starts empty. */
    void start(UUID sessionId, UUID mapId, Instant at) {
        byMap.put(mapId, started(sessionId, mapId, at, new ArrayDeque<>()));
    }

    /**
     * A fight that starts, with these lines. Any other the map has going on ends (one the server never saw end, as the
     * map was deleted mid-fight or the server stopped).
     */
    private Going started(UUID sessionId, UUID mapId, Instant at, Deque<CombatLogLine> lines) {
        boolean another = !ended(sessionId, mapId, at);
        return new Going(kept.start(sessionId, mapId, at), lines, another);
    }

    /** Ends what goes on on the map as the database has it; false when that was not kept. */
    private boolean ended(UUID sessionId, UUID mapId, Instant at) {
        Going going = byMap.get(mapId);
        if (going == null || going.another()) {
            return kept.endAny(sessionId, mapId, at);
        }
        return going.fightId() == null || kept.end(sessionId, going.fightId(), at);
    }

    /** The fight on the campaign's map ends: the board's log is gone, the kept one stays. */
    void end(UUID sessionId, UUID mapId, Instant at) {
        boolean another = !ended(sessionId, mapId, at);
        // No fight, as memory knows without asking the database, where this end may not be written yet.
        byMap.put(mapId, new Going(null, new ArrayDeque<>(), another));
    }

    /**
     * Adds lines to the log of the fight on the map. One the log has not seen start (going on since before the logs
     * were kept, or brought back by an undo after it ended), or whose start was not kept as too much waited to be
     * written, is kept from here on, once there is room.
     */
    void add(UUID sessionId, UUID mapId, List<CombatLogLine> lines) {
        Going going = going(sessionId, mapId);
        if (going.fightId() == null) {
            going = started(sessionId, mapId, lines.getFirst().at(), going.lines());
            byMap.put(mapId, going);
        }
        if (going.fightId() != null) {
            kept.add(sessionId, going.fightId(), lines);
        }
        Deque<CombatLogLine> log = going.lines();
        synchronized (log) {
            lines.forEach(log::addLast);
            while (log.size() > MAX_LINES) {
                log.removeFirst();
            }
        }
    }

    /** The boards' logs of maps that are gone are gone too; the kept ones stay. */
    void forget(Collection<UUID> mapIds) {
        mapIds.forEach(byMap::remove);
    }

    /** The map's log, oldest first; for the players only {@code all} false leaves out the GM's lines. */
    public @NonNull List<CombatLogLine> lines(UUID sessionId, UUID mapId, boolean all) {
        Deque<CombatLogLine> log = going(sessionId, mapId).lines();
        synchronized (log) {
            return log.stream().filter(l -> all || !l.gmOnly()).toList();
        }
    }

    /** The fight going on on the map as in memory, read from the database the first time it is needed. */
    private Going going(UUID sessionId, UUID mapId) {
        Going there = byMap.get(mapId);
        if (there != null) {
            return there;
        }
        FightLogRepository.GoingOn found = kept.going(sessionId, mapId);
        Deque<CombatLogLine> lines = found.fight().map(fight -> new ArrayDeque<>(kept.latest(fight, MAX_LINES)))
                .orElseGet(ArrayDeque::new);
        // One put there meanwhile (a fight that starts, or another who read it) is the one that counts
        Going read = new Going(found.fight().orElse(null), lines, !found.sure());
        there = byMap.putIfAbsent(mapId, read);
        return there == null ? read : there;
    }
}
