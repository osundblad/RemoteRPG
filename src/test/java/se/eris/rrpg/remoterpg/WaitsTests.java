package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WaitsTests {

    private static final Duration SHORT = Duration.ofMillis(50);

    @Test
    void itLooksOnTheThreadThatWaits_untilItIsSo() {
        Set<Thread> looked = new HashSet<>();
        AtomicInteger times = new AtomicInteger();

        Waits.until("the third time", () -> {
            looked.add(Thread.currentThread());
            return times.incrementAndGet() >= 3;
        });

        assertThat(looked).containsExactly(Thread.currentThread());
        assertThat(times).hasValue(3);
    }

    @Test
    void whatIsNotSoInTime_failsTheTest_andIsNoRuntimeException() {
        assertThatThrownBy(() -> Waits.until("the impossible", SHORT, () -> false))
                .isInstanceOf(AssertionError.class)
                .hasMessage("Waited in vain for the impossible");
    }

    @Test
    void withinTellsWhetherItWasSo() {
        assertThat(Waits.within(SHORT, () -> false)).isFalse();
        assertThat(Waits.within(Duration.ofSeconds(10), () -> true)).isTrue();
    }
}
