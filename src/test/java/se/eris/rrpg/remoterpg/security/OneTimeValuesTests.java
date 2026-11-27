package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpSession;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/** A value kept in the session is taken once, with the time it was kept; anything else there is no value. */
class OneTimeValuesTests {

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");
    private static final String ATTRIBUTE = "kept";
    private final MockHttpSession session = new MockHttpSession();

    private static Clock at(Instant now) {
        return Clock.fixed(now, ZoneOffset.UTC);
    }

    @Test
    void aKeptValueIsTakenOnce_withTheTimeItWasKept() {
        OneTimeValues.keep(session, ATTRIBUTE, "a value with spaces", at(NOW));

        OneTimeValues.Kept kept = OneTimeValues.take(session, ATTRIBUTE).orElseThrow();

        assertThat(kept).isEqualTo(new OneTimeValues.Kept("a value with spaces", NOW));
        assertThat(session.getAttribute(ATTRIBUTE)).isNull();
        assertThat(OneTimeValues.take(session, ATTRIBUTE)).isEmpty();
    }

    @Test
    void aNewValueReplacesTheOneKeptBefore() {
        OneTimeValues.keep(session, ATTRIBUTE, "first", at(NOW));
        OneTimeValues.keep(session, ATTRIBUTE, "second", at(NOW.plusSeconds(1)));

        assertThat(OneTimeValues.take(session, ATTRIBUTE)).map(OneTimeValues.Kept::value).contains("second");
    }

    @Test
    void itIsOlderThanAnAgeOnlyOnceThatAgeHasPassed() {
        OneTimeValues.keep(session, ATTRIBUTE, "v", at(NOW));
        OneTimeValues.Kept kept = OneTimeValues.take(session, ATTRIBUTE).orElseThrow();

        assertThat(kept.olderThan(Duration.ofMinutes(15), at(NOW.plus(Duration.ofMinutes(15))))).isFalse();
        assertThat(kept.olderThan(Duration.ofMinutes(15), at(NOW.plus(Duration.ofMinutes(15)).plusSeconds(1))))
                .isTrue();
    }

    @Test
    void thereIsNothingToTakeWithoutASession_orWithNothingKept() {
        assertThat(OneTimeValues.take(null, ATTRIBUTE)).isEmpty();
        assertThat(OneTimeValues.take(session, ATTRIBUTE)).isEmpty();
    }

    /** What a session stored before, or by something else, cannot be read: it is no value, and it is gone. */
    @ParameterizedTest
    @ValueSource(strings = {"", "no-time", "value soon", "value 99999999999999999999", "value 9223372036854775807"})
    void whatCannotBeReadIsNoValue_andIsTakenAway(String stored) {
        session.setAttribute(ATTRIBUTE, stored);

        assertThat(OneTimeValues.take(session, ATTRIBUTE)).isEmpty();
        assertThat(session.getAttribute(ATTRIBUTE)).isNull();
    }

    @Test
    void somethingOtherThanTextIsNoValue() {
        session.setAttribute(ATTRIBUTE, 42);

        assertThat(OneTimeValues.take(session, ATTRIBUTE)).isEmpty();
    }
}
