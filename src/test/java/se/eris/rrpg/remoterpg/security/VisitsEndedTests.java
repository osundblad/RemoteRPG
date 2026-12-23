package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** When the switches of a browser ended, remembered as long as such a session is kept unused. */
class VisitsEndedTests {

    private final Clock clock = mock(Clock.class);
    private final VisitsEnded visitsEnded = new VisitsEnded(clock);

    private void at(Duration sinceTheEpoch) {
        when(clock.millis()).thenReturn(Instant.EPOCH.plus(sinceTheEpoch).toEpochMilli());
    }

    @Test
    void aSwitchKeptBeforeItsBrowsersSwitchesEndedHasEnded_oneKeptSinceHasNot() {
        at(Duration.ofSeconds(10));

        visitsEnded.ended("browser");

        assertThat(visitsEnded.endedSince("browser", 9_000)).isTrue();
        assertThat(visitsEnded.endedSince("browser", 10_000)).as("kept as they ended").isTrue();
        assertThat(visitsEnded.endedSince("browser", 11_000)).isFalse();
        assertThat(visitsEnded.endedSince("another", 9_000)).isFalse();
        assertThat(visitsEnded.endedSince(null, 9_000)).isFalse();
    }

    @Test
    void aBrowserIsForgottenOnceSuchASessionWouldHaveRunOut() {
        at(Duration.ZERO);
        visitsEnded.ended("browser");

        at(SessionLogin.KEPT_LOGGED_IN);
        visitsEnded.sweep();
        assertThat(visitsEnded.remembered()).isOne();

        at(SessionLogin.KEPT_LOGGED_IN.plusMillis(1));
        visitsEnded.sweep();
        assertThat(visitsEnded.remembered()).isZero();
    }
}
