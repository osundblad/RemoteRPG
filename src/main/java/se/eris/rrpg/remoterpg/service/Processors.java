package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * The places of all that may calculate for seconds: rolls and uploads ({@link HeavyWork}) and the derived values of
 * character sheets ({@link KeptDerivedValues}). There are half as many as there are processors, so that the rest are
 * free for play, whatever kind of work takes them, and nobody has more than half of them.
 * <p>
 * Rolls and uploads leave one place for the sheets: a roll may take many seconds, and a sheet that is changed waits a
 * second at most.
 */
@Component
class Processors {

    /** How many may calculate at once. */
    static final int IN_ALL = Math.max(2, Runtime.getRuntime().availableProcessors() / 2);
    /** How many of them may be anybody's. */
    static final int EACH = IN_ALL / 2;
    /** How many of them may be rolls and uploads. */
    static final int ROLLS = Math.max(1, IN_ALL - 1);

    private final SharedPlaces<String> places;
    /** Whether this thread has a place: what it does with it takes no other, for which it could wait in vain. */
    private final ThreadLocal<Boolean> has = ThreadLocal.withInitial(() -> false);

    Processors() {
        this(IN_ALL, EACH);
    }

    /** With so many places in all, and for each. */
    Processors(int inAll, int each) {
        this.places = new SharedPlaces<>(inAll, each);
    }

    /** A thread's place; it has none of its own when it is taken within work that has one. */
    record Held(SharedPlaces.@Nullable Place place) {
    }

    /** A place for this thread, to be given back by it with {@link #giveBack}; null when none came within so long. */
    @Nullable Held takeWithin(String who, Duration most) {
        if (has.get()) {
            return new Held(null);
        }
        SharedPlaces.Place place = places.takeWithin(who, most);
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
