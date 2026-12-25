package se.eris.rrpg.remoterpg;

import java.util.concurrent.atomic.AtomicLong;

/**
 * Ids of Telegram accounts for the tests, each given once. The clock alone does not do: two looks at it in a row often
 * show the same time, and then another account is the same one.
 */
final class TelegramIds {

    private static final AtomicLong NEXT = new AtomicLong(System.nanoTime());

    private TelegramIds() {
    }

    static long next() {
        return NEXT.getAndIncrement();
    }
}
