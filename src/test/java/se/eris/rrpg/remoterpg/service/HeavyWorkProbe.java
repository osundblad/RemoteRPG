package se.eris.rrpg.remoterpg.service;

import java.time.Duration;

/** Gives the tests of other packages a {@link HeavyWork} of their own. */
public final class HeavyWorkProbe {

    /** How many of each user's {@link #heavyWork} does at once. */
    public static final int OF_EACH = 2;

    private HeavyWorkProbe() {
    }

    /** How many of a user's rolls the app does at once. */
    public static int rollsOfEach() {
        return Processors.ROLLS_EACH;
    }

    /** How many wait for a place. */
    public static int waiting(HeavyWork heavy) {
        return heavy.waiting();
    }

    /**
     * One that does four at once and two of each user, by the owner of the projects ("ann" for
     * who may own none); whoever else waits so long.
     */
    public static HeavyWork heavyWork(Duration wait) {
        return new HeavyWork(OF_EACH,
                new Processors(2 * OF_EACH, new SharedPlaces.Bounds(OF_EACH, 2 * OF_EACH, OF_EACH)), wait,
                asking -> asking.owner() == null ? "ann" : asking.owner(), () -> false, () -> {
                });
    }
}
