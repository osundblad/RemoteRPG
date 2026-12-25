package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.dto.RemovedSignIn;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Why a browser is signed out is remembered as long as its session would have been kept unused. */
class RemovedSignInsTests {

    @Test
    void onlySoManyAreRemembered() {
        RemovedSignIns removed = new RemovedSignIns();
        RemovedSignIn discord = new RemovedSignIn(SignInProvider.DISCORD, false);
        for (int i = 0; i <= RemovedSignIns.MOST; i++) {
            removed.ended("session-" + i, discord);
        }

        assertThat(removed.of("session-0")).contains(discord);
        assertThat(removed.of("session-" + RemovedSignIns.MOST)).isEmpty();
    }

    @Test
    void isRememberedForItsSession_untilSwept() {
        AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2026-12-25T10:00:00Z"));
        Clock clock = mock(Clock.class);
        when(clock.getZone()).thenReturn(ZoneOffset.UTC);
        when(clock.millis()).thenAnswer(_ -> now.get().toEpochMilli());
        RemovedSignIns removed = new RemovedSignIns(clock);
        RemovedSignIn telegram = new RemovedSignIn(SignInProvider.TELEGRAM, true);
        removed.ended("ended", telegram);

        removed.sweep();
        assertThat(removed.of("ended")).contains(telegram);
        assertThat(removed.of("another")).isEmpty();
        assertThat(removed.of(null)).isEmpty();

        now.set(now.get().plus(SessionLogin.KEPT_LOGGED_IN).plus(Duration.ofSeconds(1)));
        removed.sweep();
        assertThat(removed.of("ended")).isEmpty();
    }
}
