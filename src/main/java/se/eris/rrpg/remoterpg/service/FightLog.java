package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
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
 * lines are kept in the database for a year (see {@link FightLogRepository}), where the past sessions are read from;
 * the last {@link #MAX_LINES} lines of each fight going on are in memory too, by map, read back from the database after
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

    /** A fight going on on a map: its id in the database (null: none is known there) and its latest lines. */
    private record Going(UUID fightId, Deque<CombatLogLine> lines) {
    }

    /** A fight starts on the map: its log starts empty. */
    void start(UUID sessionId, UUID mapId, Instant at) {
        byMap.put(mapId, new Going(kept.start(sessionId, mapId, at), new ArrayDeque<>()));
    }

    /** The fight on the map ends: the board's log is gone, the kept one stays. */
    void end(UUID mapId, Instant at) {
        byMap.remove(mapId);
        kept.end(mapId, at);
    }

    /**
     * Adds lines to the log of the fight on the map. One the log has not seen start (going on since before the logs
     * were kept, or brought back by an undo after it ended) is kept from here on.
     */
    void add(UUID sessionId, UUID mapId, List<CombatLogLine> lines) {
        Going going = going(mapId);
        if (going.fightId() == null) {
            going = new Going(kept.start(sessionId, mapId, lines.getFirst().at()), going.lines());
            byMap.put(mapId, going);
        }
        kept.add(going.fightId(), lines);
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
    public @NonNull List<CombatLogLine> lines(UUID mapId, boolean all) {
        Deque<CombatLogLine> log = going(mapId).lines();
        synchronized (log) {
            return log.stream().filter(l -> all || !l.gmOnly()).toList();
        }
    }

    /** The fight going on on the map as in memory, read from the database the first time it is needed. */
    private Going going(UUID mapId) {
        return byMap.computeIfAbsent(mapId, id -> kept.going(id)
                .map(fight -> new Going(fight, new ArrayDeque<>(kept.latest(fight, MAX_LINES))))
                .orElseGet(() -> new Going(null, new ArrayDeque<>())));
    }
}
