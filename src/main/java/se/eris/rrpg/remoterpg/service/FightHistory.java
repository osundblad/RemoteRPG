package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * What the turns of the fights going on changed, by map, in memory, for Previous: for each of the last
 * {@link #MAX_STEPS} turn changes (Next, Hold, New round, acting now, waiting), the fight, the round and the tokens'
 * states and acted marks before it, and the fight and the tokens after it, so that Previous puts back only what is as
 * the turn left it. Fewer are kept when they take much memory. Gone after a restart, when Previous only goes back
 * within the round.
 */
@Component
class FightHistory {

    /** The most turn changes kept for each fight. */
    static final int MAX_STEPS = 50;
    /** About how many bytes one fight's turn changes may take; its last one is always kept. */
    static final long MAX_BYTES = 4_000_000;
    /** About how many bytes all fights' may take: those used longest ago are forgotten first. */
    static final long MAX_ALL_BYTES = 64_000_000;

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

    /** A fight's turn changes, oldest first, and about how many bytes they take. */
    private static final class Steps {

        private final Deque<Step> steps = new ArrayDeque<>();
        private long bytes;

        void add(Step step) {
            steps.addLast(sharing(step, steps.peekLast()));
            count();
            while (steps.size() > MAX_STEPS || steps.size() > 1 && bytes > MAX_BYTES) {
                steps.removeFirst();
                count();
            }
        }

        void removeLast() {
            steps.removeLast();
            count();
        }

        /**
         * The step with what is as the one before it left it, mostly all it starts from, kept once for both.
         */
        private static Step sharing(Step step, @Nullable Step last) {
            if (last == null) {
                return step;
            }
            return new Step(step.combatBefore().equals(last.combatAfter()) ? last.combatAfter() : step.combatBefore(),
                    step.roundBefore(),
                    step.tokensBefore().equals(last.tokensAfter()) ? last.tokensAfter() : step.tokensBefore(),
                    step.combatAfter(), step.roundAfter(), step.tokensAfter());
        }

        /** Counts what the steps take, what two of them share once. */
        private void count() {
            bytes = 0;
            Step last = null;
            for (Step step : steps) {
                if (last == null || step.combatBefore() != last.combatAfter()) {
                    bytes += bytes(step.combatBefore());
                }
                if (last == null || step.tokensBefore() != last.tokensAfter()) {
                    bytes += bytes(step.tokensBefore());
                }
                bytes += bytes(step.combatAfter()) + bytes(step.tokensAfter());
                last = step;
            }
        }

        private static long bytes(String text) {
            return 2L * text.length();
        }

        private static long bytes(Map<UUID, TokenSnap> tokens) {
            return tokens.values().stream().mapToLong(token -> 200 + 100L * token.states().size()).sum();
        }
    }

    /** The fights' turn changes by map, the one used longest ago first. Read and changed under this object's lock. */
    private final Map<UUID, Steps> byMap = new LinkedHashMap<>(16, 0.75f, true);
    private long allBytes;

    synchronized void push(UUID mapId, Step step) {
        Steps fight = byMap.computeIfAbsent(mapId, _ -> new Steps());
        allBytes -= fight.bytes;
        fight.add(step);
        allBytes += fight.bytes;
        while (allBytes > MAX_ALL_BYTES && byMap.size() > 1) {
            clear(byMap.keySet().iterator().next());
        }
    }

    /** The last turn change of the map's fight, without taking it. */
    synchronized @NonNull Optional<Step> last(UUID mapId) {
        Steps fight = byMap.get(mapId);
        return fight == null ? Optional.empty() : Optional.ofNullable(fight.steps.peekLast());
    }

    /** Takes the last turn change, once it has been undone; only that one, should another have come since. */
    synchronized void drop(UUID mapId, Step step) {
        Steps fight = byMap.get(mapId);
        if (fight != null && fight.steps.peekLast() == step) {
            allBytes -= fight.bytes;
            fight.removeLast();
            allBytes += fight.bytes;
        }
    }

    /** Forgets the map's turn changes. */
    synchronized void clear(UUID mapId) {
        Steps fight = byMap.remove(mapId);
        if (fight != null) {
            allBytes -= fight.bytes;
        }
    }

    /** Forgets the turn changes of maps that are gone. */
    synchronized void forget(Collection<UUID> mapIds) {
        mapIds.forEach(this::clear);
    }

    /** How many turn changes of the map's fight are kept. */
    synchronized int kept(UUID mapId) {
        Steps fight = byMap.get(mapId);
        return fight == null ? 0 : fight.steps.size();
    }

    /** About how many bytes all fights' turn changes take. */
    synchronized long bytes() {
        return allBytes;
    }
}
