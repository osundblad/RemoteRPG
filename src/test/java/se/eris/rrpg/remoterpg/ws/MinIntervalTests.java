package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** Something is let through at most once per interval for each key. */
class MinIntervalTests {

    private final AtomicLong now = new AtomicLong(1_000);
    private final MinInterval<String> limit = new MinInterval<>(100, now::get);

    @Test
    void letsThroughOncePerIntervalForEachKey() {
        assertThat(limit.allow("alice")).isTrue();
        assertThat(limit.allow("alice")).isFalse();
        assertThat(limit.allow("bob")).as("another key").isTrue();

        now.addAndGet(99);
        assertThat(limit.allow("alice")).isFalse();
        now.addAndGet(1);
        assertThat(limit.allow("alice")).isTrue();
    }

    @Test
    void aForgottenKeyIsLetThroughAtOnce() {
        limit.allow("alice");
        limit.forget("alice");
        assertThat(limit.allow("alice")).isTrue();
    }

    @Test
    void keysNotSeenForAWhileAreForgotten() {
        limit.allow("alice");
        now.addAndGet(500);
        limit.allow("bob");

        assertThat(limit.seenWithin("alice", 400)).isFalse();
        assertThat(limit.seenWithin("bob", 400)).isTrue();
        limit.forgetOlderThan(400);
        assertThat(limit.size()).isEqualTo(1);
    }
}
