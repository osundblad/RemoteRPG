package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.SignInProvider;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** At most one message about sign-ups per interval: the first at once, the rest together once it has passed. */
class SignUpThrottleTests {

    private Instant now = Instant.parse("2026-12-02T12:00:00Z");
    private final Clock clock = new Clock() {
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
    };
    private final SignUpThrottle throttle = new SignUpThrottle(Duration.ofMinutes(10), clock);

    private static Users.SignedUp signUp(String name) {
        return new Users.SignedUp(UUID.randomUUID(), name, null, SignInProvider.TELEGRAM);
    }

    @Test
    void nothingIsDueAtFirst() {
        assertThat(throttle.due()).isEmpty();
    }

    @Test
    void theFirstIsToldAtOnce_theRestWaitForTheIntervalToPass() {
        Users.SignedUp first = signUp("First");
        Users.SignedUp second = signUp("Second");
        Users.SignedUp third = signUp("Third");

        assertThat(throttle.offer(first)).containsExactly(first);
        assertThat(throttle.offer(second)).isEmpty();
        now = now.plus(Duration.ofMinutes(9));
        assertThat(throttle.offer(third)).isEmpty();
        assertThat(throttle.due()).isEmpty();

        now = now.plus(Duration.ofMinutes(1));
        assertThat(throttle.due()).containsExactly(second, third);
        assertThat(throttle.due()).isEmpty();
    }

    @Test
    void aWaitingSignUpWhoseAccountIsDeletedIsNotToldOf() {
        throttle.offer(signUp("First"));
        Users.SignedUp gone = signUp("Gone");
        Users.SignedUp staying = signUp("Staying");
        throttle.offer(gone);
        throttle.offer(staying);

        throttle.forget(gone.userId());

        now = now.plus(Duration.ofMinutes(10));
        assertThat(throttle.due()).containsExactly(staying);
    }

    @Test
    void tellingTheWaitingStartsTheNextInterval() {
        throttle.offer(signUp("First"));
        throttle.offer(signUp("Second"));
        now = now.plus(Duration.ofMinutes(10));
        assertThat(throttle.due()).hasSize(1);

        now = now.plus(Duration.ofMinutes(9));
        Users.SignedUp next = signUp("Next");
        assertThat(throttle.offer(next)).isEmpty();
        now = now.plus(Duration.ofMinutes(1));
        assertThat(throttle.due()).containsExactly(next);
    }

    @Test
    void oneSigningUpAfterTheIntervalWhileOthersWaitWaitsWithThem() {
        Users.SignedUp second = signUp("Second");
        Users.SignedUp late = signUp("Late");
        throttle.offer(signUp("First"));
        throttle.offer(second);
        now = now.plus(Duration.ofMinutes(11));

        assertThat(throttle.offer(late)).isEmpty();
        assertThat(throttle.due()).containsExactly(second, late);
    }

    @Test
    void afterAQuietSpellTheNextIsToldAtOnce() {
        throttle.offer(signUp("First"));
        now = now.plus(Duration.ofMinutes(10));
        Users.SignedUp next = signUp("Next");

        assertThat(throttle.offer(next)).containsExactly(next);
    }

    @Test
    void withoutAnIntervalEachIsToldAtOnce() {
        SignUpThrottle none = new SignUpThrottle(Duration.ZERO, clock);
        Users.SignedUp first = signUp("First");
        Users.SignedUp second = signUp("Second");

        assertThat(none.offer(first)).containsExactly(first);
        assertThat(none.offer(second)).containsExactly(second);
    }
}
