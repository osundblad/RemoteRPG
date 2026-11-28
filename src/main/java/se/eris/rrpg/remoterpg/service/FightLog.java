package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The logs of the fights going on, by map, in memory: the last {@link #MAX_LINES} lines of each (rounds, turns, holds,
 * waits, who joined or left, states that ran out). Like the dice log, it is gone after a restart; a fight's starts
 * empty and is gone once it ends.
 */
@Component
public class FightLog {

    /** The most lines a fight's log keeps; the oldest go first. */
    static final int MAX_LINES = 200;

    private final Map<UUID, Deque<CombatLogLine>> byMap = new ConcurrentHashMap<>();

    /** Adds lines to the map's log. */
    void add(UUID mapId, List<CombatLogLine> lines) {
        Deque<CombatLogLine> log = byMap.computeIfAbsent(mapId, _ -> new ArrayDeque<>());
        synchronized (log) {
            lines.forEach(log::addLast);
            while (log.size() > MAX_LINES) {
                log.removeFirst();
            }
        }
    }

    /** The map's log, oldest first; for the players only {@code all} false leaves out the GM's lines. */
    public List<CombatLogLine> lines(UUID mapId, boolean all) {
        Deque<CombatLogLine> log = byMap.get(mapId);
        if (log == null) {
            return List.of();
        }
        synchronized (log) {
            return log.stream().filter(l -> all || !l.gmOnly()).toList();
        }
    }

    /** Forgets the map's log. */
    void clear(UUID mapId) {
        byMap.remove(mapId);
    }
}
