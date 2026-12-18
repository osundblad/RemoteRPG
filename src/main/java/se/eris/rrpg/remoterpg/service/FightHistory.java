package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * What the turns of the fights going on changed, by map, in memory, for Previous: for each of the last
 * {@link #MAX_STEPS} turn changes (Next, Hold, New round, acting now, waiting), the fight, the round and the tokens'
 * states and acted marks before it, and the fight and the tokens after it, so that Previous puts back only what is as
 * the turn left it. Gone after a restart, when Previous only goes back within the round.
 */
@Component
class FightHistory {

    /** The most turn changes kept for each fight. */
    static final int MAX_STEPS = 50;

    /** A token's states and acted mark at one moment. */
    record TokenSnap(List<StateSnap> states, boolean acted) {
    }

    /** One of a token's states at one moment. */
    record StateSnap(UUID stateId, Integer turnsLeft, UUID turnOf) {

        static @NonNull StateSnap of(TokenState state) {
            return new StateSnap(state.getStateId(), state.getTurnsLeft(), state.getTurnOf());
        }

        @NonNull TokenState state() {
            return new TokenState(stateId, turnsLeft, turnOf);
        }
    }

    /**
     * A turn change: the fight as JSON ({@link JsonColumn#COMBAT}), the round and the
     * map's tokens before and after it.
     */
    record Step(String combatBefore, int roundBefore, Map<UUID, TokenSnap> tokensBefore, String combatAfter,
                int roundAfter, Map<UUID, TokenSnap> tokensAfter) {

        Combat before() {
            return JsonColumn.COMBAT.read(combatBefore);
        }
    }

    private final Map<UUID, Deque<Step>> byMap = new ConcurrentHashMap<>();

    void push(UUID mapId, Step step) {
        Deque<Step> steps = byMap.computeIfAbsent(mapId, _ -> new ArrayDeque<>());
        synchronized (steps) {
            steps.addLast(step);
            while (steps.size() > MAX_STEPS) {
                steps.removeFirst();
            }
        }
    }

    /** The last turn change of the map's fight, without taking it. */
    @NonNull Optional<Step> last(UUID mapId) {
        Deque<Step> steps = byMap.get(mapId);
        if (steps == null) {
            return Optional.empty();
        }
        synchronized (steps) {
            return Optional.ofNullable(steps.peekLast());
        }
    }

    /** Takes the last turn change, once it has been undone; only that one, should another have come since. */
    void drop(UUID mapId, Step step) {
        Deque<Step> steps = byMap.get(mapId);
        if (steps != null) {
            synchronized (steps) {
                if (steps.peekLast() == step) {
                    steps.removeLast();
                }
            }
        }
    }

    /** Forgets the map's turn changes. */
    void clear(UUID mapId) {
        byMap.remove(mapId);
    }
}
