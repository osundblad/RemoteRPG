package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A participant's pings and rolls closer together than their intervals do not go out. */
class CommandThrottlesTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final CommandThrottles throttles = new CommandThrottles(now::get);
    private final UUID alice = UUID.randomUUID();
    private final UUID bob = UUID.randomUUID();

    @Test
    void aPingTooSoonAfterTheLastIsDropped_perParticipant() {
        assertThat(throttles.ping(alice)).isTrue();
        assertThat(throttles.ping(alice)).isFalse();
        assertThat(throttles.ping(bob)).isTrue();

        now.addAndGet(CommandThrottles.PING_INTERVAL_MS);
        assertThat(throttles.ping(alice)).isTrue();
    }

    @Test
    void aRollTooSoonAfterTheLastIsRefused_perParticipant() {
        throttles.roll(alice);

        assertThatThrownBy(() -> throttles.roll(alice))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode().value()).isEqualTo(429);
                    assertThat(e.getReason()).isEqualTo("Rolling too fast, wait a moment");
                });
        assertThatCode(() -> throttles.roll(bob)).doesNotThrowAnyException();
        now.addAndGet(CommandThrottles.ROLL_INTERVAL_MS);
        assertThatCode(() -> throttles.roll(alice)).doesNotThrowAnyException();
    }

    @Test
    void pingsAndRollsAreCountedApart() {
        throttles.roll(alice);

        assertThat(throttles.ping(alice)).isTrue();
    }

    @Test
    void timesOlderThanAMinuteAreForgotten() {
        throttles.ping(alice);
        throttles.roll(alice);
        now.addAndGet(CommandThrottles.FORGET_AFTER_MS);
        throttles.ping(bob);
        now.addAndGet(1);

        throttles.forget();

        assertThat(throttles.remembered()).isOne();
    }
}
