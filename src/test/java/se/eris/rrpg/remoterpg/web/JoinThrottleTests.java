package se.eris.rrpg.remoterpg.web;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Wrong join codes are counted per browser, per address of its own, and for the whole server. */
class JoinThrottleTests {

    /** A clock the test moves by hand. */
    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-11-17T20:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private static final String SHARED = "192.168.65.1";
    private final TestClock clock = new TestClock();
    /** 3 wrong codes per browser and per address, 5 for the whole server; the Docker Desktop gateway is shared. */
    private final JoinThrottle throttle = new JoinThrottle(3, 5, Set.of(SHARED), Duration.ofMinutes(10), clock);

    private static void assertTooMany(ThrowingCallable attempt) {
        assertThatThrownBy(attempt).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aBrowserIsStoppedAfterTooManyWrongCodes() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-1", SHARED); // a wrong code: not cleared
        }

        assertTooMany(() -> throttle.attempt("browser-1", SHARED));
    }

    /** Behind Docker Desktop everybody arrives from the gateway: one player's typos must not stop the others. */
    @Test
    void otherBrowsersBehindASharedAddressAreNotStopped() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-1", SHARED);
        }

        assertThatCode(() -> throttle.attempt("browser-2", SHARED)).doesNotThrowAnyException();
    }

    /** Where the address is a person's own, changing the browser (or its cookie) does not help a guesser. */
    @Test
    void anAddressOfItsOwnIsStoppedWhateverTheBrowser() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-" + i, "203.0.113.7");
        }

        assertTooMany(() -> throttle.attempt("fresh-browser", "203.0.113.7"));
        assertThatCode(() -> throttle.attempt("fresh-browser", "203.0.113.8")).doesNotThrowAnyException();
    }

    @Test
    void theWholeServerIsStoppedAfterTooManyWrongCodesHoweverTheyAreSpread() {
        for (int i = 0; i < 5; i++) {
            throttle.attempt("browser-" + i, SHARED);
        }

        assertTooMany(() -> throttle.attempt("fresh-browser", "203.0.113.9"));
        assertTooMany(() -> throttle.attempt(null, null));
    }

    @Test
    void refusedAttemptsAreNotCounted() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-1", SHARED);
        }
        for (int i = 0; i < 10; i++) {
            assertTooMany(() -> throttle.attempt("browser-1", SHARED));
        }

        // only the three wrong codes count towards the whole server's five
        throttle.attempt("browser-2", SHARED);
        throttle.attempt("browser-3", SHARED);
        assertTooMany(() -> throttle.attempt("browser-4", SHARED));
    }

    @Test
    void aBrowserThatSendsNothingToTellItByIsCountedByAddressAndInAll() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt(null, "203.0.113.7");
        }

        assertTooMany(() -> throttle.attempt(null, "203.0.113.7"));
        assertThatCode(() -> throttle.attempt(null, SHARED)).doesNotThrowAnyException();
    }

    @Test
    void wrongCodesOutOfTheWindowNoLongerCount() {
        throttle.attempt("browser-1", SHARED);
        clock.now = clock.now.plus(Duration.ofMinutes(6));
        throttle.attempt("browser-1", SHARED);
        throttle.attempt("browser-1", SHARED);
        assertTooMany(() -> throttle.attempt("browser-1", SHARED));

        clock.now = clock.now.plus(Duration.ofMinutes(5)); // the first is now eleven minutes old
        assertThatCode(() -> throttle.attempt("browser-1", SHARED)).doesNotThrowAnyException();
    }

    @Test
    void rightCodesAreNotCounted() {
        for (int i = 0; i < 10; i++) {
            throttle.attempt("browser-1", "203.0.113.7").cleared();
        }

        assertThatCode(() -> throttle.attempt("browser-1", "203.0.113.7")).doesNotThrowAnyException();
    }

    @Test
    void guessesSentAtOnceGetNoMoreTriesThanOneByOne() throws Exception {
        AtomicInteger passed = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (var threads = Executors.newFixedThreadPool(20)) {
            for (int i = 0; i < 20; i++) {
                int n = i;
                threads.submit(() -> {
                    go.await();
                    try {
                        throttle.attempt("browser-" + n, SHARED); // each a wrong code, from browsers of its own
                        passed.incrementAndGet();
                    } catch (ResponseStatusException tooMany) {
                        // refused
                    }
                    return null;
                });
            }
            go.countDown();
        }

        assertThat(passed).hasValue(5); // the whole server's limit
    }

    @Test
    void theSweepForgetsBrowsersAndAddressesWithNothingRecent() {
        throttle.attempt("browser-1", "203.0.113.7");
        throttle.sweep();
        assertThat(throttle.clients()).isEqualTo(2);

        clock.now = clock.now.plus(Duration.ofMinutes(11));
        throttle.sweep();
        assertThat(throttle.clients()).isZero();
    }
}
