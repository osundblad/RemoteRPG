package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * The places of all that may calculate for seconds: rolls and uploads ({@link HeavyWork}) and the derived values of
 * character sheets ({@link KeptDerivedValues}). There are half as many as there are processors, though at least three,
 * so that the rest are free for play, whatever kind of work takes them.
 * <p>
 * Rolls and uploads, which may take many seconds, leave one place for the sheets, and nobody has more than half the
 * places for them. Beside those one may have one place more for sheets, so that who rolls does not wait for themselves
 * to open one; and of their own work that waits, a roll goes before the sheets. No two kinds of work of one user take
 * all the places. Whoever waits has no place meanwhile.
 */
@Component
class Processors {

    /** How many may calculate at once. */
    static final int IN_ALL = Math.max(3, Runtime.getRuntime().availableProcessors() / 2);
    /** How many of them may be rolls and uploads. */
    static final int ROLLS = IN_ALL - 1;
    /** How many of those may be anybody's. */
    static final int ROLLS_EACH = IN_ALL / 2;
    /** How many places anybody may have, for rolls and sheets together. */
    static final int EACH = ROLLS_EACH + 1;

    private final SharedPlaces<String> places;
    /** Whether this thread has a place: what it does with it takes no other, for which it could wait in vain. */
    private final ThreadLocal<Boolean> has = ThreadLocal.withInitial(() -> false);

    Processors() {
        this(IN_ALL, new SharedPlaces.Bounds(EACH, ROLLS, ROLLS_EACH));
    }

    /** With so many places in all, those of rolls and uploads being the bounded ones. */
    Processors(int inAll, SharedPlaces.Bounds bounds) {
        this.places = new SharedPlaces<>(inAll, bounds);
    }

    /** A thread's place; it has none of its own when it is taken within work that has one. */
    record Held(SharedPlaces.@Nullable Place place) {
    }

    /**
     * A place for a sheet, for this thread, to be given back by it with {@link #giveBack}; null when none came within
     * so long.
     */
    @Nullable Held forSheet(String who, Duration most) {
        return takeWithin(who, most, false);
    }

    /** As {@link #forSheet}, for a roll or an upload. */
    @Nullable Held forRoll(String who, Duration most) {
        return takeWithin(who, most, true);
    }

    private @Nullable Held takeWithin(String who, Duration most, boolean isRoll) {
        if (has.get()) {
            return new Held(null);
        }
        SharedPlaces.Place place = places.takeWithin(who, most, isRoll);
        if (place == null) {
            return null;
        }
        has.set(true);
        return new Held(place);
    }

    void giveBack(Held held) {
        if (held.place() != null) {
            has.remove();
            places.giveBack(held.place());
        }
    }

    /** How many wait for a place. */
    int waiting() {
        return places.waiting();
    }
}
