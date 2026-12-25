package se.eris.rrpg.remoterpg;

import java.util.concurrent.atomic.AtomicLong;

/**
 * Ids for the Telegram accounts of the tests, each given once: the time alone is the same for two asked for right after
 * each other.
 */
final class UniqueIds {

    private static final AtomicLong LAST = new AtomicLong(System.nanoTime());

    private UniqueIds() {
    }

    static long next() {
        return LAST.incrementAndGet();
    }
}
