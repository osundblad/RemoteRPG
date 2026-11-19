package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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

    private final TestClock clock = new TestClock();
    private final JoinThrottle throttle = new JoinThrottle(3, Duration.ofMinutes(10), clock);

    @Test
    void aClientIsStoppedAfterTooManyWrongCodes() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("10.0.0.1"); // a wrong code: not cleared
        }

        assertThatThrownBy(() -> throttle.attempt("10.0.0.1"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void otherClientsAreNotStopped() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("10.0.0.1");
        }

        assertThatCode(() -> throttle.attempt("10.0.0.2")).doesNotThrowAnyException();
    }

    @Test
    void wrongCodesOutOfTheWindowNoLongerCount() {
        throttle.attempt("10.0.0.1");
        clock.now = clock.now.plus(Duration.ofMinutes(6));
        throttle.attempt("10.0.0.1");
        throttle.attempt("10.0.0.1");
        assertThatThrownBy(() -> throttle.attempt("10.0.0.1")).isInstanceOf(ResponseStatusException.class);

        clock.now = clock.now.plus(Duration.ofMinutes(5)); // the first is now eleven minutes old
        assertThatCode(() -> throttle.attempt("10.0.0.1")).doesNotThrowAnyException();
    }

    @Test
    void rightCodesAreNotCounted() {
        for (int i = 0; i < 10; i++) {
            throttle.attempt("10.0.0.1").cleared();
        }

        assertThatCode(() -> throttle.attempt("10.0.0.1")).doesNotThrowAnyException();
    }

    @Test
    void guessesSentAtOnceGetNoMoreTriesThanOneByOne() throws Exception {
        java.util.concurrent.atomic.AtomicInteger passed = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
        try (var threads = java.util.concurrent.Executors.newFixedThreadPool(20)) {
            for (int i = 0; i < 20; i++) {
                threads.submit(() -> {
                    go.await();
                    try {
                        throttle.attempt("10.0.0.1"); // each a wrong code
                        passed.incrementAndGet();
                    } catch (ResponseStatusException tooMany) {
                        // refused
                    }
                    return null;
                });
            }
            go.countDown();
        }

        assertThat(passed).hasValue(3);
    }

    @Test
    void theSweepForgetsClientsWithNothingRecent() {
        throttle.attempt("10.0.0.1");
        throttle.sweep();
        assertThat(throttle.clients()).isEqualTo(1);

        clock.now = clock.now.plus(Duration.ofMinutes(11));
        throttle.sweep();
        assertThat(throttle.clients()).isZero();
    }
}
